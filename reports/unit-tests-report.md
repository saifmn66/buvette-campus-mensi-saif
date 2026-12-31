# Unit Test Report — BuvetteCampus

- **Specification reference:** [`SPECIFICATION.md`](../SPECIFICATION.md)
- **Command executed:** `npm test` (`jest --passWithNoTests`)
- **Overall result:** **38 passed, 10 failed** (3 test suites)

> **Important rule from `SPECIFICATION.md`:**  
> Whenever the code and the specification disagree, **the code is wrong**. These unit tests are written against the specification, so every failure below points to a real bug in `src/`.

| Part | File Under Test | Test Suite | Passed / Failed |
| --- | --- | --- | --- |
| **1. `cafeService`** | `src/cafeteria/cafeService.js` | `tests/unit/cafeService.test.js` | 8 failed |
| **2. `format`** | `src/domain/format.js` | `tests/unit/format.test.js` | 0 failed (3 lint issues) |
| **3. `pricing`** | `src/domain/pricing.js` | `tests/unit/pricing.test.js` | 2 failed |

---

## Part 1: `cafeService` (`src/cafeteria/cafeService.js`)

The service enforces business rules **RG-01 to RG-11** (card management, top-ups, orders, receipts, serving, cancelling, and history). **8 unit tests failed**, exposing 8 bugs.

---

### 1.1 Unknown card returns HTTP `400` instead of `404` (**RG-01**)
- **Failing test:** `getCard › rejects unknown card with 404 (RG-01)`
- **What the spec says:** Looking up or using a card that does not exist must be refused with status **`404`**.
- **What happened:** The service threw `CafeError` with `status: 400`.
- **Where:** `src/cafeteria/cafeService.js:57`
- **Buggy code:**
  ```js
  throw new CafeError(400, 'Carte inconnue');
  ```
- **What it should be:**
  ```js
  throw new CafeError(404, 'Carte inconnue');
  ```
- **Why it matters:** Clients and API consumers rely on `404` to distinguish a missing resource (card not created yet) from a malformed request (`400`, invalid email). Because `findExistingCard` is reused by `getCard`, `placeOrder`, and `listOrders`, this single line breaks all three endpoints.

---

### 1.2 Minimum top-up of `5 TND` is wrongly rejected (**RG-02**)
- **Failing test:** `topUp › accepts minimum amount of 5 TND (RG-02)`
- **What the spec says:** The top-up amount must be an integer between **5 and 20 TND inclusive**.
- **What happened:** Topping up with `5` threw `CafeError(400, 'Montant invalide')`.
- **Where:** `src/cafeteria/cafeService.js:39`
- **Buggy code:**
  ```js
  if (!Number.isInteger(amount) || amount <= MIN_TOPUP || amount > MAX_TOPUP) {
  ```
- **What it should be:**
  ```js
  if (!Number.isInteger(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
  ```
- **Why it matters:** Off-by-one boundary bug (`<=` instead of `<`). Only amounts strictly below `5` (e.g., `4`) should be rejected.

---

### 1.3 Balance reaching exactly `50 TND` is wrongly rejected (**RG-02**)
- **Failing test:** `topUp › accepts top-up reaching exact maximum balance of 50 TND (RG-02)`
- **What the spec says:** A card balance cannot exceed **50 TND**, and **exactly 50 TND must be accepted**.
- **What happened:** Topping up a card with `40 TND` by `10 TND` (new balance `50 TND`) threw `CafeError(409, 'Plafond du solde dépassé')`.
- **Where:** `src/cafeteria/cafeService.js:45`
- **Buggy code:**
  ```js
  if (newBalance >= MAX_BALANCE_CENTS) {
  ```
- **What it should be:**
  ```js
  if (newBalance > MAX_BALANCE_CENTS) {
  ```
- **Why it matters:** Off-by-one boundary bug (`>=` instead of `>`). Students are blocked from reaching the exact allowed cap of `50.00 TND`.

---

### 1.4 Orders with `6` articles are allowed (**RG-03**)
- **Failing test:** `placeOrder › rejects orders exceeding maximum articles`
- **What the spec says:** An order must contain **1 to 5 articles total** (sum of all item quantities).
- **What happened:** Placing an order with quantity `6` succeeded and resolved with `total: 24`.
- **Where:** `src/cafeteria/cafeService.js:25`
- **Buggy code:**
  ```js
  const MAX_ARTICLES = 6;
  ```
- **What it should be:**
  ```js
  const MAX_ARTICLES = 5;
  ```
- **Why it matters:** Violates the order size limit by allowing one extra item.

---

### 1.5 Ordering the exact remaining stock is wrongly rejected (**RG-04**)
- **Failing test:** `placeOrder › accepts ordering exact available stock (RG-04)`
- **What the spec says:** Quantity cannot exceed stock, and ordering **exactly the available stock must be accepted**.
- **What happened:** Ordering `2` sandwiches when `stock` is `2` threw `CafeError(409, 'Stock insuffisant')`.
- **Where:** `src/cafeteria/cafeService.js:89`
- **Buggy code:**
  ```js
  if (item.quantity >= dish.stock) {
  ```
- **What it should be:**
  ```js
  if (item.quantity > dish.stock) {
  ```
- **Why it matters:** Off-by-one boundary bug (`>=` instead of `>`). The last available unit(s) of a dish can never be sold.

---

### 1.6 Receipt email displays the subtotal instead of the discounted total (**RG-08**)
- **Failing test:** `placeOrder › sends receipt with discounted total rather than subtotal (RG-08)`
- **What the spec says:** The confirmation email must show the **total actually paid** (after coffee offer and promo code discounts), formatted to 2 decimal places.
- **What happened:** For a `4.00 TND` sandwich with `ETU10` (10% off → `3.60 TND` paid), the email said:
  - Actual: `"Total payé : 4.00 TND. Solde restant : 46.40 TND."`
  - Expected: `"Total payé : 3.60 TND. Solde restant : 46.40 TND."`
- **Where:** `src/cafeteria/cafeService.js:118`
- **Buggy code:**
  ```js
  text: receiptText({ totalCents: pricing.subtotal, balanceCents: card.balanceCents - pricing.total }),
  ```
- **What it should be:**
  ```js
  text: receiptText({ totalCents: pricing.total, balanceCents: card.balanceCents - pricing.total }),
  ```
- **Why it matters:** The student receives an inconsistent receipt where the amount shown as paid does not match what was deducted from their balance.

---

### 1.7 Failed email delivery still reports `emailSent: true` (**RG-08**)
- **Failing test:** `placeOrder › handles mailer failure without rejecting the order`
- **What the spec says:** If sending the receipt email fails, the order remains valid and the response must indicate **`emailSent: false`**.
- **What happened:** When `mailer.send` rejected with `new Error('SMTP error')`, the order succeeded (good), **but returned `emailSent: true`** (wrong).
- **Where:** `src/cafeteria/cafeService.js:121`
- **Buggy code:**
  ```js
  } catch {
    emailSent = true;
  }
  ```
- **What it should be:**
  ```js
  } catch {
    emailSent = false;
  }
  ```
- **Why it matters:** The failure is silently hidden from the caller, making it impossible to know that the receipt was not sent.

---

### 1.8 Refund amount on cancellation is 10x too high (**RG-10**)
- **Failing test:** `cancelOrder › successfully cancels an order and refunds it`
- **What the spec says:** Cancelling a `preparing` order refunds the exact amount paid in TND (amounts are stored internally in cents).
- **What happened:** For `totalCents: 1000` (**10.00 TND**), `cancelOrder` returned **`refund: 100`**.
- **Where:** `src/cafeteria/cafeService.js:152`
- **Buggy code:**
  ```js
  return { id, status: 'cancelled', refund: order.totalCents / 10 };
  ```
- **What it should be:**
  ```js
  return { id, status: 'cancelled', refund: order.totalCents / 100 };
  ```
- **Why it matters:** Dividing by `10` instead of `100` reports ten times the actual refund amount.

---

## Part 2: `format` (`src/domain/format.js`)

This module formats currency amounts and builds the receipt email text (**RG-08**).

### Functional Test Result: **All tests pass (0 failed)**
- `formatAmount` correctly converts cents to TND strings with 2 decimal places:
  - `585` → `"5.85"`
  - `0` → `"0.00"`
  - `500` → `"5.00"`
  - `12550` → `"125.50"`
- `receiptText` correctly includes both `Total payé` and `Solde restant`:
  - Remaining balance `499` cents (`4.99 TND`, strictly below 5 TND) → includes **`Solde faible.`**
  - Remaining balance `0` cents (`0.00 TND`) → includes **`Solde faible.`**
  - Remaining balance `500` cents (`5.00 TND`) → does **not** include `Solde faible.`

### Code Quality / Lint Issues Found
Even though the behavior is correct, `formatAmount` (`src/domain/format.js:14-19`) contains 3 static-analysis issues that will fail ESLint (`npm run lint` uses `--max-warnings 0`):

```js
// Current code
function formatAmount(cents) {
  let result = (cents / 100).toFixed(2); // 1. should be const (prefer-const)
  const unused = cents;                  // 2. unused variable (no-unused-vars)
  console.log('formatAmount', cents);    // 3. debug log (no-console warning)
  return result;
}
```

**What it should be:**
```js
function formatAmount(cents) {
  return (cents / 100).toFixed(2);
}
```

---

## Part 3: `pricing` (`src/domain/pricing.js`)

This module calculates the subtotal, coffee formula discount (**RG-05**), promo code discount (**RG-06**), and final total. **2 unit tests failed**, exposing 2 bugs.

---

### 3.1 Coffee formula discounts *all* coffees instead of just the first (**RG-05**)
- **Failing test:** `computeTotal › applies coffee discount to only one drink when ordering a meal and multiple drinks (RG-05)`
- **What the spec says:** When an order contains at least one meal (`plat`) and at least one coffee (`boisson`), **only the first coffee is free**. Any additional coffees must be paid for.
- **What happened:** For 1 meal (`4.00 TND`) + 2 coffees (`1.50 TND` each):
  - Actual: `coffeeDiscount: 300` (`3.00 TND` — both coffees free), `total: 400`
  - Expected: `coffeeDiscount: 150` (`1.50 TND` — only 1 coffee free), `total: 550`
- **Where:** `src/domain/pricing.js:19`
- **Buggy code:**
  ```js
  const coffeeDiscount = hasMeal && drink ? drink.priceCents * drink.quantity : 0;
  ```
- **What it should be:**
  ```js
  const coffeeDiscount = hasMeal && drink ? drink.priceCents : 0;
  ```
- **Why it matters:** Every extra coffee in a meal order is mistakenly given away for free.

---

### 3.2 Promo code `ETU10` is applied *before* the coffee discount (**RG-06**)
- **Failing test:** `computeTotal › applies coffee and promotional discounts together`
- **What the spec says:** The 10% promo discount applies **after** the coffee formula discount (i.e. on `subtotal - coffeeDiscount`, not on `subtotal`).
- **What happened:** For 1 meal (`10.00 TND`) + 1 coffee (`2.00 TND`) with `ETU10`:
  - `subtotal` = `1200` (`12.00 TND`)
  - `coffeeDiscount` = `200` (`2.00 TND`)
  - `afterOffer` = `1000` (`10.00 TND`)
  - Actual: `promoDiscount: 120` (10% of `1200`)
  - Expected: `promoDiscount: 100` (10% of `1000`)
- **Where:** `src/domain/pricing.js:22`
- **Buggy code:**
  ```js
  const promoDiscount = promoApplied ? subtotal / 10 : 0;
  ```
- **What it should be:**
  ```js
  const promoDiscount = promoApplied ? afterOffer / 10 : 0;
  ```
- **Why it matters:** Customers receive a larger discount than specified because the 10% is calculated on the price of the free coffee as well.

---

## Quick Note Outside Unit Tests

While reviewing the codebase, one additional bug was spotted in the repository layer (not covered by unit tests, but important for integration tests):
- **RG-11** (`src/cafeteria/pgCafeRepository.js:118`): `listOrdersByCard` uses `ORDER BY id ASC` (oldest first) instead of `ORDER BY id DESC` (most recent first).
