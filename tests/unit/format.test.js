
const { formatAmount, receiptText } = require('../../src/domain/format');

describe('formatAmount', () => {
  test('formats integer cents correctly', () => {
    expect(formatAmount(585)).toBe('5.85');
  });

  test('formats zero correctly', () => {
    expect(formatAmount(0)).toBe('0.00');
  });

  test('formats whole amounts with two decimals', () => {
    expect(formatAmount(500)).toBe('5.00');
  });

  test('formats large amounts correctly', () => {
    expect(formatAmount(12550)).toBe('125.50');
  });
});

describe('receiptText', () => {
  test('generates a receipt with total and remaining balance', () => {
    const result = receiptText({
      totalCents: 650,
      balanceCents: 1000
    });

    expect(result).toBe(
      'Total payé : 6.50 TND. Solde restant : 10.00 TND.'
    );
  });

  test('adds low balance warning when balance is below 5 TND', () => {
    const result = receiptText({
      totalCents: 650,
      balanceCents: 499
    });

    expect(result).toContain('Solde faible.');
  });

  test('does not add low balance warning when balance is 5 TND', () => {
    const result = receiptText({
      totalCents: 650,
      balanceCents: 500
    });

    expect(result).not.toContain('Solde faible.');
  });

  test('handles zero remaining balance', () => {
    const result = receiptText({
      totalCents: 500,
      balanceCents: 0
    });

    expect(result).toContain('Solde restant : 0.00 TND.');
    expect(result).toContain('Solde faible.');
  });
});
