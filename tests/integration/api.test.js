const request = require('supertest');
const { Pool } = require('pg');
const { createApp } = require('../../src/app');
const { initDb } = require('../../src/db/init');

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/buvettecampus';

describe('BuvetteCampus API integration tests', () => {
  let pool;
  let mailer;
  let app;

  beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL });
    mailer = { send: jest.fn().mockResolvedValue(undefined) };
    app = createApp({ pool, mailer });
  });

  beforeEach(async () => {
    await initDb(pool);
    mailer.send.mockClear();
    mailer.send.mockResolvedValue(undefined);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  // ------------------------------------------
  // MENU
  // ------------------------------------------

  describe('GET /menu', () => {
    test('returns the initial menu with prices and starting stock', async () => {
      const res = await request(app).get('/menu');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { id: 1, name: 'Sandwich thon', type: 'plat', price: 4, stock: 20 },
        { id: 2, name: 'Pizza', type: 'plat', price: 6.5, stock: 10 },
        { id: 3, name: 'Salade', type: 'plat', price: 5, stock: 8 },
        { id: 4, name: 'Café', type: 'boisson', price: 1.5, stock: 50 },
      ]);
    });
  });

  // ------------------------------------------
  // CARDS & TOP-UPS (RG-01, RG-02)
  // ------------------------------------------

  describe('Cards and top-ups (RG-01, RG-02)', () => {
    test('creates a card on first top-up and normalizes email case', async () => {
      const topUpRes = await request(app)
        .post('/cards/Sara@Test.tn/topups')
        .send({ amount: 15 });

      expect(topUpRes.status).toBe(200);
      expect(topUpRes.body).toEqual({ email: 'sara@test.tn', balance: 15 });

      const getRes = await request(app).get('/cards/sara@test.tn');
      expect(getRes.status).toBe(200);
      expect(getRes.body).toEqual({ email: 'sara@test.tn', balance: 15 });
    });

    test('returns 404 for unknown card and 400 for invalid email', async () => {
      const unknownRes = await request(app).get('/cards/nobody@test.tn');
      expect(unknownRes.status).toBe(404);
      expect(unknownRes.body).toHaveProperty('error');

      const invalidRes = await request(app).get('/cards/not-an-email');
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body).toHaveProperty('error');
    });

    test('accepts boundary top-ups (5, 20, exact balance 50) and rejects invalid ones', async () => {
      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 4 })).status).toBe(400);
      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 21 })).status).toBe(400);
      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 10.5 })).status).toBe(400);

      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 5 })).status).toBe(200);
      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 20 })).status).toBe(200);
      expect((await request(app).post('/cards/a@test.tn/topups').send({ amount: 20 })).status).toBe(200);

      const exactCap = await request(app).post('/cards/a@test.tn/topups').send({ amount: 5 });
      expect(exactCap.status).toBe(200);
      expect(exactCap.body.balance).toBe(50);

      const overCap = await request(app).post('/cards/a@test.tn/topups').send({ amount: 5 });
      expect(overCap.status).toBe(409);
      expect(overCap.body).toHaveProperty('error');
    });
  });

  // ------------------------------------------
  // ORDERS (RG-03 to RG-08)
  // ------------------------------------------

  describe('POST /orders (RG-03 to RG-08)', () => {
    test('places order, applies coffee offer + ETU10, debits card, decrements stock, sends receipt', async () => {
      await request(app).post('/cards/etu@test.tn/topups').send({ amount: 20 });

      const orderRes = await request(app)
        .post('/orders')
        .send({
          email: 'etu@test.tn',
          items: [
            { dishId: 2, quantity: 1 }, // Pizza 6.50
            { dishId: 4, quantity: 2 }, // 2x Café 1.50 (1st free -> 1.50)
          ],
          promoCode: 'ETU10', // (6.50 + 1.50) * 0.90 = 7.20
        });

      expect(orderRes.status).toBe(201);
      expect(orderRes.body).toEqual({
        id: 1,
        email: 'etu@test.tn',
        total: 7.2,
        status: 'preparing',
        emailSent: true,
      });

      const cardRes = await request(app).get('/cards/etu@test.tn');
      expect(cardRes.body.balance).toBe(12.8);

      const menuRes = await request(app).get('/menu');
      expect(menuRes.body.find((d) => d.id === 2).stock).toBe(9);
      expect(menuRes.body.find((d) => d.id === 4).stock).toBe(48);

      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'etu@test.tn',
          subject: 'Commande 1 confirmée',
          text: expect.stringContaining('Total payé : 7.20 TND'),
        }),
      );
    });

    test('includes low balance warning when remaining balance is below 5 TND (RG-08)', async () => {
      await request(app).post('/cards/low@test.tn/topups').send({ amount: 5 });

      const res = await request(app)
        .post('/orders')
        .send({ email: 'low@test.tn', items: [{ dishId: 1, quantity: 1 }] });

      expect(res.status).toBe(201);
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringContaining('Solde faible'),
        }),
      );
    });

    test('keeps order valid with emailSent: false when mailer fails (RG-08)', async () => {
      await request(app).post('/cards/mail@test.tn/topups').send({ amount: 10 });
      mailer.send.mockRejectedValueOnce(new Error('SMTP down'));

      const res = await request(app)
        .post('/orders')
        .send({ email: 'mail@test.tn', items: [{ dishId: 1, quantity: 1 }] });

      expect(res.status).toBe(201);
      expect(res.body.emailSent).toBe(false);

      const cardRes = await request(app).get('/cards/mail@test.tn');
      expect(cardRes.body.balance).toBe(6);
    });

    test('rejects promo code reuse even after cancellation (RG-06)', async () => {
      await request(app).post('/cards/promo@test.tn/topups').send({ amount: 20 });

      const first = await request(app)
        .post('/orders')
        .send({ email: 'promo@test.tn', items: [{ dishId: 1, quantity: 1 }], promoCode: 'ETU10' });
      expect(first.status).toBe(201);

      const cancel = await request(app).delete(`/orders/${first.body.id}`);
      expect(cancel.status).toBe(200);

      const second = await request(app)
        .post('/orders')
        .send({ email: 'promo@test.tn', items: [{ dishId: 1, quantity: 1 }], promoCode: 'ETU10' });
      expect(second.status).toBe(400);
      expect(second.body).toHaveProperty('error');
    });

    test('rejects order when balance is insufficient without debiting or changing stock (RG-07)', async () => {
      await request(app).post('/cards/broke@test.tn/topups').send({ amount: 5 });

      const res = await request(app)
        .post('/orders')
        .send({ email: 'broke@test.tn', items: [{ dishId: 2, quantity: 1 }] }); // Pizza 6.50 > 5.00

      expect(res.status).toBe(409);
      expect((await request(app).get('/cards/broke@test.tn')).body.balance).toBe(5);
      expect((await request(app).get('/menu')).body.find((d) => d.id === 2).stock).toBe(10);
    });

    test('validates order rules (RG-03, RG-04, RG-06)', async () => {
      await request(app).post('/cards/rules@test.tn/topups').send({ amount: 20 });

      // Unknown card
      expect(
        (await request(app).post('/orders').send({ email: 'ghost@test.tn', items: [{ dishId: 1, quantity: 1 }] })).status,
      ).toBe(404);
      // Empty order
      expect((await request(app).post('/orders').send({ email: 'rules@test.tn', items: [] })).status).toBe(400);
      // Invalid quantity
      expect(
        (await request(app).post('/orders').send({ email: 'rules@test.tn', items: [{ dishId: 1, quantity: 0 }] })).status,
      ).toBe(400);
      // More than 5 articles
      expect(
        (await request(app).post('/orders').send({ email: 'rules@test.tn', items: [{ dishId: 1, quantity: 6 }] })).status,
      ).toBe(400);
      // Duplicate dish
      expect(
        (
          await request(app)
            .post('/orders')
            .send({ email: 'rules@test.tn', items: [{ dishId: 1, quantity: 1 }, { dishId: 1, quantity: 1 }] })
        ).status,
      ).toBe(400);
      // Unknown dish
      expect(
        (await request(app).post('/orders').send({ email: 'rules@test.tn', items: [{ dishId: 999, quantity: 1 }] })).status,
      ).toBe(404);
      // Unknown promo code
      expect(
        (
          await request(app)
            .post('/orders')
            .send({ email: 'rules@test.tn', items: [{ dishId: 1, quantity: 1 }], promoCode: 'NOPE' })
        ).status,
      ).toBe(400);
    });
  });

  // ------------------------------------------
  // SERVE & CANCEL (RG-09, RG-10)
  // ------------------------------------------

  describe('Serving and cancelling orders (RG-09, RG-10)', () => {
    test('serves a preparing order and refuses status changes afterwards', async () => {
      await request(app).post('/cards/serve@test.tn/topups').send({ amount: 10 });
      const created = await request(app)
        .post('/orders')
        .send({ email: 'serve@test.tn', items: [{ dishId: 1, quantity: 1 }] });

      const served = await request(app).patch(`/orders/${created.body.id}/serve`);
      expect(served.status).toBe(200);
      expect(served.body).toEqual({ id: created.body.id, status: 'served' });

      expect((await request(app).patch(`/orders/${created.body.id}/serve`)).status).toBe(409);
      expect((await request(app).delete(`/orders/${created.body.id}`)).status).toBe(409);
      expect((await request(app).patch('/orders/999/serve')).status).toBe(404);
    });

    test('cancels a preparing order, refunds balance, and restores dish stock', async () => {
      await request(app).post('/cards/cancel@test.tn/topups').send({ amount: 10 });
      const created = await request(app)
        .post('/orders')
        .send({ email: 'cancel@test.tn', items: [{ dishId: 1, quantity: 2 }] }); // 8.00

      const cancelled = await request(app).delete(`/orders/${created.body.id}`);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toEqual({ id: created.body.id, status: 'cancelled', refund: 8 });

      expect((await request(app).get('/cards/cancel@test.tn')).body.balance).toBe(10);
      expect((await request(app).get('/menu')).body.find((d) => d.id === 1).stock).toBe(20);

      expect((await request(app).delete(`/orders/${created.body.id}`)).status).toBe(409);
      expect((await request(app).patch(`/orders/${created.body.id}/serve`)).status).toBe(409);
      expect((await request(app).delete('/orders/999')).status).toBe(404);
    });
  });

  // ------------------------------------------
  // ORDER HISTORY (RG-11)
  // ------------------------------------------

  describe('GET /cards/:email/orders (RG-11)', () => {
    test('lists only that card orders, most recent first', async () => {
      await request(app).post('/cards/alice@test.tn/topups').send({ amount: 20 });
      await request(app).post('/cards/bob@test.tn/topups').send({ amount: 20 });

      const first = await request(app)
        .post('/orders')
        .send({ email: 'alice@test.tn', items: [{ dishId: 1, quantity: 1 }] });
      await request(app)
        .post('/orders')
        .send({ email: 'bob@test.tn', items: [{ dishId: 2, quantity: 1 }] });
      const second = await request(app)
        .post('/orders')
        .send({ email: 'alice@test.tn', items: [{ dishId: 3, quantity: 1 }] });

      const history = await request(app).get('/cards/alice@test.tn/orders');
      expect(history.status).toBe(200);
      expect(history.body).toEqual([
        { id: second.body.id, total: 5, status: 'preparing' },
        { id: first.body.id, total: 4, status: 'preparing' },
      ]);

      expect((await request(app).get('/cards/missing@test.tn/orders')).status).toBe(404);
    });
  });
});
