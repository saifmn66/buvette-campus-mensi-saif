const { test, expect } = require('@playwright/test');

test.describe('BuvetteCampus web page (E2E)', () => {
  test('displays the initial menu and allows checking an unknown card balance', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'BuvetteCampus' })).toBeVisible();
    await expect(page.locator('#menu li')).toHaveCount(4);
    await expect(page.locator('#menu')).toContainText('Sandwich thon : 4.00 TND');
    await expect(page.locator('#menu')).toContainText('Pizza : 6.50 TND');
    await expect(page.locator('#menu')).toContainText('Salade : 5.00 TND');
    await expect(page.locator('#menu')).toContainText('Café : 1.50 TND');

    await page.fill('#email', 'unknown-e2e@test.tn');
    await page.click('#show-balance');
    await expect(page.getByTestId('balance')).toHaveText('Solde : aucune carte');
  });

  test('tops up a card and updates the displayed balance without reloading', async ({ page }) => {
    await page.goto('/');

    await page.fill('#email', 'topup-e2e@test.tn');
    await page.fill('#amount', '15');
    await page.click('#topup');

    await expect(page.locator('#message')).toHaveText('Recharge effectuée : 15.00 TND');
    await expect(page.locator('#message')).toHaveClass(/ok/);
    await expect(page.getByTestId('balance')).toHaveText('Solde : 15.00 TND');
  });

  test('shows the API error message when a top-up is rejected', async ({ page }) => {
    await page.goto('/');

    await page.fill('#email', 'badtopup-e2e@test.tn');
    await page.fill('#amount', '4');
    await page.click('#topup');

    await expect(page.locator('#message')).toHaveText('Montant invalide');
    await expect(page.locator('#message')).toHaveClass(/error/);
  });

  test('places an order and updates the displayed balance and stock without reloading', async ({ page }) => {
    await page.goto('/');

    await page.fill('#email', 'order-e2e@test.tn');
    await page.fill('#amount', '20');
    await page.click('#topup');
    await expect(page.getByTestId('balance')).toHaveText('Solde : 20.00 TND');

    // 1x Sandwich thon (4.00 TND) + 2x Café (1st free -> 1.50 TND) = 5.50 TND
    await page.getByLabel('Quantité Sandwich thon').fill('1');
    await page.getByLabel('Quantité Café').fill('2');
    await page.click('#order');

    await expect(page.locator('#message')).toContainText('confirmée, total 5.50 TND');
    await expect(page.locator('#message')).toHaveClass(/ok/);
    // Balance must update immediately without reloading the page
    await expect(page.getByTestId('balance')).toHaveText('Solde : 14.50 TND');
  });

  test('applies the ETU10 promo code entered in uppercase', async ({ page }) => {
    await page.goto('/');

    await page.fill('#email', 'promo-e2e@test.tn');
    await page.fill('#amount', '20');
    await page.click('#topup');
    await expect(page.getByTestId('balance')).toHaveText('Solde : 20.00 TND');

    // Salade 5.00 TND with ETU10 -> 4.50 TND
    await page.getByLabel('Quantité Salade').fill('1');
    await page.fill('#promo', 'ETU10');
    await page.click('#order');

    await expect(page.locator('#message')).toContainText('confirmée, total 4.50 TND');
    await expect(page.locator('#message')).toHaveClass(/ok/);
    await expect(page.getByTestId('balance')).toHaveText('Solde : 15.50 TND');
  });

  test('displays the exact API error message when an order fails', async ({ page }) => {
    await page.goto('/');

    await page.fill('#email', 'error-e2e@test.tn');
    await page.fill('#amount', '5');
    await page.click('#topup');
    await expect(page.getByTestId('balance')).toHaveText('Solde : 5.00 TND');

    // Pizza (6.50 TND) exceeds the 5.00 TND balance -> API returns "Solde insuffisant"
    await page.getByLabel('Quantité Pizza').fill('1');
    await page.click('#order');

    await expect(page.locator('#message')).toHaveText('Solde insuffisant');
    await expect(page.locator('#message')).toHaveClass(/error/);
  });
});
