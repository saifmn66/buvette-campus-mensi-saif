# E2E Test Report — BuvetteCampus

- **Specification reference:** [`SPECIFICATION.md`](../SPECIFICATION.md)
- **Test file:** [`tests/e2e/cafet.spec.js`](../tests/e2e/cafet.spec.js)
- **Command executed:** `npx playwright test tests/e2e/cafet.spec.js --headed`
- **Browser config:** Google Chrome (`channel: 'chrome'` in `playwright.config.js`)
- **Overall result:** **3 passed, 3 failed** (22.7s)

> **Important rule from `SPECIFICATION.md`:**  
> Whenever the code and the specification disagree, **the code is wrong**. All 3 failures below point to real frontend bugs in `public/cafet.js`.

| Test | Area | Status |
| --- | --- | --- |
| `displays the initial menu and allows checking an unknown card balance` | Menu & card lookup | **Passed** |
| `tops up a card and updates the displayed balance without reloading` | Top-up flow | **Passed** |
| `shows the API error message when a top-up is rejected` | Top-up error display | **Passed** |
| `places an order and updates the displayed balance and stock without reloading` | Balance refresh after order | **Failed** |
| `applies the ETU10 promo code entered in uppercase` | Promo code handling | **Failed** |
| `displays the exact API error message when an order fails` | Order error display | **Failed** |

---

## Failing Tests (3 failed)

### 1. Balance does not update after placing an order
- **Failing test:** `BuvetteCampus web page (E2E) › places an order and updates the displayed balance and stock without reloading`
- **What the spec says:** *"Après une recharge ou une commande, le solde affiché est à jour sans recharger la page."*
- **What happened:** The order succeeded with the right total (`5.50 TND`), **but the displayed balance stayed stuck at `20.00 TND`**:
  - Actual: `Solde : 20.00 TND`
  - Expected: `Solde : 14.50 TND`
- **Where:** `public/cafet.js:82`
- **Buggy code:**
  ```js
  showMessage(`Commande ${body.id} confirmée, total ${money(body.total)}`, 'ok');
  await loadMenu();
  ```
- **What it should be:**
  ```js
  showMessage(`Commande ${body.id} confirmée, total ${money(body.total)}`, 'ok');
  await loadMenu();
  await refreshBalance();
  ```
- **Why it matters:** Users see an outdated balance after ordering unless they manually click « Voir mon solde » or reload the page.

---

### 2. Promo code `ETU10` is lowercased before being sent to the API
- **Failing test:** `BuvetteCampus web page (E2E) › applies the ETU10 promo code entered in uppercase`
- **What the spec says:** The valid promo code is **`ETU10`** (uppercase, **RG-06**).
- **What happened:** Entering `ETU10` in the promo input caused the request to fail with `"Une erreur est survenue"` (because the frontend sent `"etu10"` instead of `"ETU10"`, and bug #3 masked the API error `"Code promo inconnu"`):
  - Actual: `"Une erreur est survenue"`
  - Expected: `"confirmée, total 4.50 TND"`
- **Where:** `public/cafet.js:74`
- **Buggy code:**
  ```js
  body: JSON.stringify({ email: currentEmail(), items, promoCode: promoCode === '' ? undefined : promoCode.toLowerCase() }),
  ```
- **What it should be:**
  ```js
  body: JSON.stringify({ email: currentEmail(), items, promoCode: promoCode === '' ? undefined : promoCode }),
  ```
- **Why it matters:** The promo code can never be used successfully through the web page.

---

### 3. Order errors display a generic message instead of the API error
- **Failing test:** `BuvetteCampus web page (E2E) › displays the exact API error message when an order fails`
- **What the spec says:** *"Le message sous les formulaires annonce la confirmation de la commande (avec son total) ou l'erreur renvoyée par l'API."*
- **What happened:** Ordering a `6.50 TND` pizza with a `5.00 TND` balance returned `409 { error: "Solde insuffisant" }`, **but the page displayed a hardcoded generic message**:
  - Actual: `"Une erreur est survenue"`
  - Expected: `"Solde insuffisant"`
- **Where:** `public/cafet.js:78`
- **Buggy code:**
  ```js
  if (!response.ok) {
    showMessage('Une erreur est survenue', 'error');
    return;
  }
  ```
- **What it should be:**
  ```js
  if (!response.ok) {
    showMessage(body.error, 'error');
    return;
  }
  ```
- **Why it matters:** Users cannot tell why their order was rejected (insufficient balance, invalid promo code, out of stock, too many articles, etc.).

---

## Passing Tests (3 passed)

- **`displays the initial menu and allows checking an unknown card balance`**: Loads all 4 dishes with starting prices and displays `Solde : aucune carte` for an unknown email.
- **`tops up a card and updates the displayed balance without reloading`**: Tops up `15.00 TND`, displays `Recharge effectuée : 15.00 TND` with class `ok`, and updates the balance to `Solde : 15.00 TND`.
- **`shows the API error message when a top-up is rejected`**: Submitting `4` TND displays the exact API error `Montant invalide` with class `error`.
