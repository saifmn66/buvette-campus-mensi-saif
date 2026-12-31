# Integration Test Report — BuvetteCampus

- **Specification reference:** [`SPECIFICATION.md`](../SPECIFICATION.md)
- **Test file:** [`tests/integration/api.test.js`](../tests/integration/api.test.js)
- **Command executed:** `npx jest tests/integration/api.test.js`
- **Database setup:** Uses `process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/buvettecampus'` (matching `src/server.js` and `docker-compose.yml`). `@testcontainers/postgresql` could not run on Node `v20.19.6` because `undici` requires Node 22+ (`package.json` `engines`). Each test resets PostgreSQL via `initDb(pool)`.
- **Overall result:** **12 passed, 1 failed** (1 test suite, 1.98s)

> **Important rule from `SPECIFICATION.md`:**  
> Whenever the code and the specification disagree, **the code is wrong**. The failure below points to a real bug in `src/cafeteria/pgCafeRepository.js`.

| Area | Endpoint(s) | Rules Covered | Passed / Failed |
| --- | --- | --- | --- |
| **Menu** | `GET /menu` | Initial menu | 1 passed / 0 failed |
| **Cards & Top-ups** | `GET /cards/:email`, `POST /cards/:email/topups` | RG-01, RG-02 | 3 passed / 0 failed |
| **Orders** | `POST /orders` | RG-03 to RG-08 | 6 passed / 0 failed |
| **Serve & Cancel** | `PATCH /orders/:id/serve`, `DELETE /orders/:id` | RG-09, RG-10 | 2 passed / 0 failed |
| **Order History** | `GET /cards/:email/orders` | RG-11 | 0 passed / **1 failed** |

---

## Failing Test

### 1. Order history is sorted oldest-first instead of most-recent-first (**RG-11**)
- **Failing test:** `GET /cards/:email/orders (RG-11) › lists only that card orders, most recent first`
- **What the spec says:** A card's order history must list **only that card's orders**, sorted **from most recent to oldest**.
- **What happened:** Alice placed order `id: 1` (`4 TND`), Bob placed order `id: 2` (`6.5 TND`), and Alice placed order `id: 3` (`5 TND`). Filtering by Alice worked correctly (Bob's order was excluded), **but the order was reversed**:
  - Actual: `[{ id: 1, total: 4, status: 'preparing' }, { id: 3, total: 5, status: 'preparing' }]`
  - Expected: `[{ id: 3, total: 5, status: 'preparing' }, { id: 1, total: 4, status: 'preparing' }]`
- **Where:** `src/cafeteria/pgCafeRepository.js:118`
- **Buggy code:**
  ```sql
  SELECT id, (total * 100)::int AS "totalCents", status FROM orders WHERE card_email = $1 ORDER BY id ASC
  ```
- **What it should be:**
  ```sql
  SELECT id, (total * 100)::int AS "totalCents", status FROM orders WHERE card_email = $1 ORDER BY id DESC
  ```
- **Why it matters:** Users and API clients expect the newest orders at the top of the history list; `ORDER BY id ASC` shows the oldest orders first.

---

## Passing Tests (12 passed)

### `GET /menu`
- Returns the 4 starting dishes (`Sandwich thon`, `Pizza`, `Salade`, `Café`) with their exact prices and initial stock.

### Cards and top-ups (**RG-01, RG-02**)
- Creates a card on first top-up and normalizes email case (`Sara@Test.tn` → `sara@test.tn`).
- Returns `404` for an unknown card and `400` for an invalid email, each with `{ error }`.
- Accepts boundary top-ups (`5`, `20`, and reaching exact balance `50`), and rejects `4`, `21`, `10.5` (`400`), and exceeding `50` (`409`).

### `POST /orders` (**RG-03 to RG-08**)
- Applies both the coffee offer and `ETU10` after it (`Pizza 6.50 + 2× Café 1.50 → 7.20`), debits the card balance, decrements dish stock in PostgreSQL, and sends a receipt with `Total payé : 7.20 TND`.
- Includes the `Solde faible` warning in the receipt when the remaining balance is strictly below `5 TND`.
- Keeps the order valid (`201`) and returns `emailSent: false` when `mailer.send` throws an error.
- Rejects reusing `ETU10` even after the first order is cancelled (`400`).
- Rejects orders when balance is insufficient (`409`) without debiting the card or changing dish stock.
- Enforces order validation rules: unknown card (`404`), empty order (`400`), quantity `0` (`400`), more than 5 articles (`400`), duplicate dish (`400`), unknown dish (`404`), and unknown promo code (`400`).

### Serving and cancelling orders (**RG-09, RG-10**)
- Transitions a `preparing` order to `served`, then rejects serving again (`409`), cancelling (`409`), and serving an unknown order (`404`).
- Cancels a `preparing` order, refunds the exact amount paid, restores dish stock in PostgreSQL, then rejects cancelling again (`409`), serving (`409`), and cancelling an unknown order (`404`).
