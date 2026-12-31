
const { createCafeService } = require("../../src/cafeteria/cafeService");
const { CafeError } = require("../../src/cafeteria/cafeError");

describe("CafeService", () => {
  let repository;
  let mailer;
  let service;

  beforeEach(() => {
    repository = {
      findCard: jest.fn(),
      saveCard: jest.fn(),
      findDish: jest.fn(),
      placeOrder: jest.fn(),
      findOrder: jest.fn(),
      setStatus: jest.fn(),
      cancelOrder: jest.fn(),
      listOrdersByCard: jest.fn(),
    };

    mailer = {
      send: jest.fn().mockResolvedValue(undefined),
    };

    service = createCafeService({ repository, mailer });
  });

  // ==========================================
  // TOP UP TESTS
  // ==========================================

  describe("topUp", () => {
    test("successfully recharges a new card", async () => {
      repository.findCard.mockResolvedValue(null);

      const result = await service.topUp({
        email: "TEST@example.com",
        amount: 10,
      });

      expect(result).toEqual({
        email: "test@example.com",
        balance: 10,
      });

      expect(repository.saveCard).toHaveBeenCalledWith({
        email: "test@example.com",
        balanceCents: 1000,
        promoUsed: false,
      });
    });

    test("rejects invalid email", async () => {
      await expect(
        service.topUp({
          email: "invalid",
          amount: 10,
        })
      ).rejects.toThrow(CafeError);
    });

    test("rejects amount below minimum", async () => {
      await expect(
        service.topUp({
          email: "test@example.com",
          amount: 4,
        })
      ).rejects.toMatchObject({ status: 400, message: "Montant invalide" });
    });

    test("accepts minimum amount of 5 TND (RG-02)", async () => {
      repository.findCard.mockResolvedValue(null);

      const result = await service.topUp({
        email: "test@example.com",
        amount: 5,
      });

      expect(result).toEqual({
        email: "test@example.com",
        balance: 5,
      });
    });

    test("accepts maximum amount of 20 TND (RG-02)", async () => {
      repository.findCard.mockResolvedValue(null);

      const result = await service.topUp({
        email: "test@example.com",
        amount: 20,
      });

      expect(result).toEqual({
        email: "test@example.com",
        balance: 20,
      });
    });

    test("accepts top-up reaching exact maximum balance of 50 TND (RG-02)", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 4000,
        promoUsed: false,
      });

      const result = await service.topUp({
        email: "test@example.com",
        amount: 10,
      });

      expect(result).toEqual({
        email: "test@example.com",
        balance: 50,
      });
    });

    test("rejects non-integer amount (RG-02)", async () => {
      await expect(
        service.topUp({
          email: "test@example.com",
          amount: 10.5,
        })
      ).rejects.toMatchObject({ status: 400, message: "Montant invalide" });
    });

    test("rejects amount above maximum", async () => {
      await expect(
        service.topUp({
          email: "test@example.com",
          amount: 21,
        })
      ).rejects.toThrow("Montant invalide");
    });

    test("rejects balance exceeding maximum", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 4900,
        promoUsed: false,
      });

      await expect(
        service.topUp({
          email: "test@example.com",
          amount: 10,
        })
      ).rejects.toThrow("Plafond du solde dépassé");
    });
  });

  // ==========================================
  // GET CARD TESTS
  // ==========================================

  describe("getCard", () => {
    test("returns card information", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 1500,
        promoUsed: false,
      });

      const result = await service.getCard({
        email: "TEST@example.com",
      });

      expect(result).toEqual({
        email: "test@example.com",
        balance: 15,
      });
    });

    test("rejects unknown card with 404 (RG-01)", async () => {
      repository.findCard.mockResolvedValue(null);

      await expect(
        service.getCard({
          email: "test@example.com",
        })
      ).rejects.toMatchObject({ status: 404, message: "Carte inconnue" });
    });
  });

  // ==========================================
  // PLACE ORDER TESTS
  // ==========================================

  describe("placeOrder", () => {
    beforeEach(() => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 5000,
        promoUsed: false,
      });

      repository.findDish.mockImplementation(async (id) => {
        const dishes = {
          1: {
            id: 1,
            name: "Sandwich",
            type: "plat",
            priceCents: 400,
            stock: 20,
          },
          2: {
            id: 2,
            name: "Cafe",
            type: "boisson",
            priceCents: 150,
            stock: 50,
          },
        };

        return dishes[id] || null;
      });

      repository.placeOrder.mockResolvedValue({ id: 1 });
    });

    test("successfully places an order", async () => {
      const result = await service.placeOrder({
        email: "test@example.com",
        items: [{ dishId: 1, quantity: 1 }],
      });

      expect(result).toEqual({
        id: 1,
        email: "test@example.com",
        total: 4,
        status: "preparing",
        emailSent: true,
      });

      expect(repository.placeOrder).toHaveBeenCalled();
      expect(mailer.send).toHaveBeenCalled();
    });

    test("rejects empty order", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [],
        })
      ).rejects.toThrow("Commande vide");
    });

    test("rejects invalid quantity", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 0 }],
        })
      ).rejects.toThrow("Quantité invalide");
    });

    test("rejects duplicate dishes", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [
            { dishId: 1, quantity: 1 },
            { dishId: 1, quantity: 2 },
          ],
        })
      ).rejects.toThrow("Plat en double");
    });

    test("rejects unknown dish", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 999, quantity: 1 }],
        })
      ).rejects.toThrow("Plat inconnu");
    });

    test("rejects insufficient stock", async () => {
      repository.findDish.mockResolvedValue({
        id: 1,
        name: "Sandwich",
        type: "plat",
        priceCents: 400,
        stock: 2,
      });

      // Quantity 3 is greater than stock 2,
      // but stays below the maximum of 5 articles.
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 3 }],
        })
      ).rejects.toThrow("Stock insuffisant");
    });

    test("accepts ordering exact available stock (RG-04)", async () => {
      repository.findDish.mockResolvedValue({
        id: 1,
        name: "Sandwich",
        type: "plat",
        priceCents: 400,
        stock: 2,
      });

      const result = await service.placeOrder({
        email: "test@example.com",
        items: [{ dishId: 1, quantity: 2 }],
      });

      expect(result.total).toBe(8);
    });

    test("rejects orders exceeding maximum articles", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 6 }],
        })
      ).rejects.toThrow("Maximum 5 articles par commande");
    });

    test("rejects insufficient balance", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 100,
        promoUsed: false,
      });

      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 1 }],
        })
      ).rejects.toThrow("Solde insuffisant");
    });

    test("rejects unknown promotional code", async () => {
      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 1 }],
          promoCode: "INVALID",
        })
      ).rejects.toThrow("Code promo inconnu");
    });

    test("rejects already used promotional code", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 5000,
        promoUsed: true,
      });

      await expect(
        service.placeOrder({
          email: "test@example.com",
          items: [{ dishId: 1, quantity: 1 }],
          promoCode: "ETU10",
        })
      ).rejects.toThrow("Code promo déjà utilisé");
    });

    test("sends receipt with discounted total rather than subtotal (RG-08)", async () => {
      await service.placeOrder({
        email: "test@example.com",
        items: [{ dishId: 1, quantity: 1 }],
        promoCode: "ETU10",
      });

      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "test@example.com",
          subject: "Commande 1 confirmée",
          text: expect.stringContaining("Total payé : 3.60 TND"),
        })
      );
    });

    test("handles mailer failure without rejecting the order", async () => {
      mailer.send.mockRejectedValue(new Error("SMTP error"));

      const result = await service.placeOrder({
        email: "test@example.com",
        items: [{ dishId: 1, quantity: 1 }],
      });

      // The order must succeed even if email delivery fails.
      expect(result.id).toBe(1);
      expect(result.emailSent).toBe(false);

      // Verify that email sending was attempted.
      expect(mailer.send).toHaveBeenCalledTimes(1);

      // Verify that the order was still saved.
      expect(repository.placeOrder).toHaveBeenCalledTimes(1);
    });
  });

  // ==========================================
  // SERVE ORDER TESTS
  // ==========================================

  describe("serveOrder", () => {
    test("successfully serves an order", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "preparing",
      });

      const result = await service.serveOrder({ id: 1 });

      expect(result).toEqual({
        id: 1,
        status: "served",
      });

      expect(repository.setStatus).toHaveBeenCalledWith(
        1,
        "served"
      );
    });

    test("rejects serving an already served order", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "served",
      });

      await expect(
        service.serveOrder({ id: 1 })
      ).rejects.toThrow(
        "La commande ne peut plus changer de statut"
      );
    });

    test("rejects serving a cancelled order (RG-09)", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "cancelled",
      });

      await expect(
        service.serveOrder({ id: 1 })
      ).rejects.toMatchObject({
        status: 409,
        message: "La commande ne peut plus changer de statut",
      });
    });

    test("rejects unknown order", async () => {
      repository.findOrder.mockResolvedValue(null);

      await expect(
        service.serveOrder({ id: 999 })
      ).rejects.toThrow("Commande introuvable");
    });
  });

  // ==========================================
  // CANCEL ORDER TESTS
  // ==========================================

  describe("cancelOrder", () => {
    test("successfully cancels an order and refunds it", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "preparing",
        totalCents: 1000,
      });

      const result = await service.cancelOrder({ id: 1 });

      expect(result).toEqual({
        id: 1,
        status: "cancelled",
        refund: 10,
      });

      expect(repository.cancelOrder).toHaveBeenCalledWith(1);
    });

    test("rejects cancelling an unknown order with 404 (RG-10)", async () => {
      repository.findOrder.mockResolvedValue(null);

      await expect(
        service.cancelOrder({ id: 999 })
      ).rejects.toMatchObject({ status: 404, message: "Commande introuvable" });
    });

    test("rejects cancellation of served order", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "served",
        totalCents: 1000,
      });

      await expect(
        service.cancelOrder({ id: 1 })
      ).rejects.toThrow("Commande déjà servie");
    });

    test("rejects cancellation of already cancelled order", async () => {
      repository.findOrder.mockResolvedValue({
        id: 1,
        status: "cancelled",
        totalCents: 1000,
      });

      await expect(
        service.cancelOrder({ id: 1 })
      ).rejects.toThrow("Commande déjà annulée");
    });
  });

  // ==========================================
  // LIST ORDERS TESTS
  // ==========================================

  describe("listOrders", () => {
    test("returns card orders", async () => {
      repository.findCard.mockResolvedValue({
        email: "test@example.com",
        balanceCents: 2000,
        promoUsed: false,
      });

      repository.listOrdersByCard.mockResolvedValue([
        {
          id: 2,
          totalCents: 650,
          status: "preparing",
        },
        {
          id: 1,
          totalCents: 400,
          status: "served",
        },
      ]);

      const result = await service.listOrders({
        email: "test@example.com",
      });

      expect(result).toEqual([
        {
          id: 2,
          total: 6.5,
          status: "preparing",
        },
        {
          id: 1,
          total: 4,
          status: "served",
        },
      ]);

      expect(repository.listOrdersByCard).toHaveBeenCalledWith(
        "test@example.com"
      );
    });
  });
});
