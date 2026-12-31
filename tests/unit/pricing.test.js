
const { computeTotal } = require('../../src/domain/pricing');

describe('computeTotal', () => {
  test('calculates subtotal without discounts', () => {
    const result = computeTotal({
      lines: [
        { type: 'plat', priceCents: 400, quantity: 2 }
      ],
      promoApplied: false
    });

    expect(result).toEqual({
      subtotal: 800,
      coffeeDiscount: 0,
      promoDiscount: 0,
      total: 800
    });
  });

  test('applies coffee discount when ordering a meal and a drink', () => {
    const result = computeTotal({
      lines: [
        { type: 'plat', priceCents: 400, quantity: 1 },
        { type: 'boisson', priceCents: 150, quantity: 1 }
      ],
      promoApplied: false
    });

    expect(result.coffeeDiscount).toBe(150);
    expect(result.total).toBe(400);
  });

  test('applies coffee discount to only one drink when ordering a meal and multiple drinks (RG-05)', () => {
    const result = computeTotal({
      lines: [
        { type: 'plat', priceCents: 400, quantity: 1 },
        { type: 'boisson', priceCents: 150, quantity: 2 }
      ],
      promoApplied: false
    });

    expect(result.subtotal).toBe(700);
    expect(result.coffeeDiscount).toBe(150);
    expect(result.promoDiscount).toBe(0);
    expect(result.total).toBe(550);
  });

  test('does not apply coffee discount without a meal', () => {
    const result = computeTotal({
      lines: [
        { type: 'boisson', priceCents: 150, quantity: 2 }
      ],
      promoApplied: false
    });

    expect(result.coffeeDiscount).toBe(0);
    expect(result.total).toBe(300);
  });

  test('applies promotional discount of 10%', () => {
    const result = computeTotal({
      lines: [
        { type: 'plat', priceCents: 1000, quantity: 1 }
      ],
      promoApplied: true
    });

    expect(result.subtotal).toBe(1000);
    expect(result.promoDiscount).toBe(100);
    expect(result.total).toBe(900);
  });

  test('applies coffee and promotional discounts together', () => {
    const result = computeTotal({
      lines: [
        { type: 'plat', priceCents: 1000, quantity: 1 },
        { type: 'boisson', priceCents: 200, quantity: 1 }
      ],
      promoApplied: true
    });

    expect(result.subtotal).toBe(1200);
    expect(result.coffeeDiscount).toBe(200);
    expect(result.promoDiscount).toBe(100);
    expect(result.total).toBe(900);
  });

  test('returns zero for an empty order', () => {
    const result = computeTotal({
      lines: [],
      promoApplied: false
    });

    expect(result.total).toBe(0);
  });
});
