/**
 * cafeService.js : les règles de gestion de la cafétéria (RG-01 à RG-11).
 *
 * createCafeService({ repository, mailer })
 *   repository : accès aux données, voir pgCafeRepository.js
 *   mailer     : { send({ to, subject, text }) }
 *
 * Les montants échangés avec le repository sont en centimes.
 *
 * topUp({ email, amount })           recharge une carte, renvoie { email, balance }
 * getCard({ email })                 renvoie { email, balance }
 * placeOrder({ email, items, promoCode })
 *                                    renvoie { id, email, total, status, emailSent }
 * serveOrder({ id })                 renvoie { id, status: 'served' }
 * cancelOrder({ id })                renvoie { id, status: 'cancelled', refund }
 * listOrders({ email })              renvoie [{ id, total, status }], la plus récente d'abord
 */

const { CafeError } = require('./cafeError');
const { computeTotal } = require('../domain/pricing');
const { receiptText } = require('../domain/format');

const MIN_TOPUP = 5;
const MAX_TOPUP = 20;
const MAX_BALANCE_CENTS = 50 * 100;
// RG-03 : maximum 5 articles par commande (et non 6)
// const MAX_ARTICLES = 6;
const MAX_ARTICLES = 5;
const PROMO_CODE = 'ETU10';

function normalizeEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) {
    throw new CafeError(400, 'E-mail invalide');
  }
  return email.trim().toLowerCase();
}

function createCafeService({ repository, mailer }) {
  async function topUp({ email: rawEmail, amount }) {
    const email = normalizeEmail(rawEmail);
    // RG-02 : le montant minimum de recharge (5 TND) est inclus (< au lieu de <=)
    // if (!Number.isInteger(amount) || amount <= MIN_TOPUP || amount > MAX_TOPUP) {
    if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      throw new CafeError(400, 'Montant invalide');
    }

    const card = await repository.findCard(email);
    const newBalance = (card ? card.balanceCents : 0) + amount * 100;
    // RG-02 : un solde exactement égal à 50 TND est accepté (> au lieu de >=)
    // if (newBalance >= MAX_BALANCE_CENTS) {
    if (newBalance > MAX_BALANCE_CENTS) {
      throw new CafeError(409, 'Plafond du solde dépassé');
    }

    await repository.saveCard({ email, balanceCents: newBalance, promoUsed: card ? card.promoUsed : false });
    return { email, balance: newBalance / 100 };
  }

  async function findExistingCard(rawEmail) {
    const email = normalizeEmail(rawEmail);
    const card = await repository.findCard(email);
    if (!card) {
      // RG-01 : une carte inconnue renvoie 404 (et non 400)
      // throw new CafeError(400, 'Carte inconnue');
      throw new CafeError(404, 'Carte inconnue');
    }
    return card;
  }

  async function getCard({ email }) {
    const card = await findExistingCard(email);
    return { email: card.email, balance: card.balanceCents / 100 };
  }

  async function placeOrder({ email: rawEmail, items, promoCode }) {
    const card = await findExistingCard(rawEmail);

    if (!Array.isArray(items) || items.length === 0) {
      throw new CafeError(400, 'Commande vide');
    }
    if (!items.every((item) => Number.isInteger(item.quantity) && item.quantity >= 1)) {
      throw new CafeError(400, 'Quantité invalide');
    }
    if (items.reduce((sum, item) => sum + item.quantity, 0) > MAX_ARTICLES) {
      throw new CafeError(400, 'Maximum 5 articles par commande');
    }
    if (new Set(items.map((item) => item.dishId)).size !== items.length) {
      throw new CafeError(400, 'Plat en double');
    }

    const lines = [];
    for (const item of items) {
      const dish = await repository.findDish(item.dishId);
      if (!dish) {
        throw new CafeError(404, 'Plat inconnu');
      }
      // RG-04 : commander exactement le stock disponible est accepté (> au lieu de >=)
      // if (item.quantity >= dish.stock) {
      if (item.quantity > dish.stock) {
        throw new CafeError(409, 'Stock insuffisant');
      }
      lines.push({ dishId: dish.id, type: dish.type, priceCents: dish.priceCents, quantity: item.quantity });
    }

    const promoApplied = promoCode !== undefined && promoCode !== null && promoCode !== '';
    if (promoApplied && promoCode !== PROMO_CODE) {
      throw new CafeError(400, 'Code promo inconnu');
    }
    if (promoApplied && card.promoUsed) {
      throw new CafeError(400, 'Code promo déjà utilisé');
    }

    const pricing = computeTotal({ lines, promoApplied });
    if (pricing.total > card.balanceCents) {
      throw new CafeError(409, 'Solde insuffisant');
    }

    const order = await repository.placeOrder({
      email: card.email,
      lines,
      totalCents: pricing.total,
      promoUsed: promoApplied,
    });

    let emailSent = true;
    try {
      await mailer.send({
        to: card.email,
        subject: `Commande ${order.id} confirmée`,
        // RG-08 : le reçu doit afficher le total payé après réductions (pricing.total, pas pricing.subtotal)
        // text: receiptText({ totalCents: pricing.subtotal, balanceCents: card.balanceCents - pricing.total }),
        text: receiptText({ totalCents: pricing.total, balanceCents: card.balanceCents - pricing.total }),
      });
    } catch {
      // RG-08 : si l'envoi de l'e-mail échoue, la réponse doit indiquer emailSent: false
      // emailSent = true;
      emailSent = false;
    }

    return { id: order.id, email: card.email, total: pricing.total / 100, status: 'preparing', emailSent };
  }

  async function findExistingOrder(id) {
    const order = await repository.findOrder(id);
    if (!order) {
      throw new CafeError(404, 'Commande introuvable');
    }
    return order;
  }

  async function serveOrder({ id }) {
    const order = await findExistingOrder(id);
    if (order.status !== 'preparing') {
      throw new CafeError(409, 'La commande ne peut plus changer de statut');
    }
    await repository.setStatus(id, 'served');
    return { id, status: 'served' };
  }

  async function cancelOrder({ id }) {
    const order = await findExistingOrder(id);
    if (order.status === 'served') {
      throw new CafeError(409, 'Commande déjà servie');
    }
    if (order.status === 'cancelled') {
      throw new CafeError(409, 'Commande déjà annulée');
    }
    await repository.cancelOrder(id);
    // RG-10 : les montants sont en centimes, il faut diviser par 100 (et non 10) pour obtenir des TND
    // return { id, status: 'cancelled', refund: order.totalCents / 10 };
    return { id, status: 'cancelled', refund: order.totalCents / 100 };
  }

  async function listOrders({ email }) {
    const card = await findExistingCard(email);
    const orders = await repository.listOrdersByCard(card.email);
    return orders.map((order) => ({ id: order.id, total: order.totalCents / 100, status: order.status }));
  }

  return { topUp, getCard, placeOrder, serveOrder, cancelOrder, listOrders };
}

module.exports = { createCafeService };
