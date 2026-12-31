/**
 * format.js : montants et texte du reçu (RG-08). Les montants sont en centimes.
 *
 * formatAmount(cents)
 *   Renvoie le montant en TND avec 2 décimales : 585 donne « 5.85 ».
 *
 * receiptText({ totalCents, balanceCents })
 *   Renvoie le texte de l'e-mail de reçu : le total payé, le solde restant,
 *   et la mention « Solde faible » si le solde restant est inférieur à 5 TND.
 */

const LOW_BALANCE_CENTS = 500;

// Ancienne fonction : erreurs ESLint (prefer-const, no-unused-vars, no-console) qui bloquent le pipeline CI
// function formatAmount(cents) {
//   let result = (cents / 100).toFixed(2);
//   const unused = cents;
//   console.log('formatAmount', cents);
//   return result;
// }
// Nouvelle fonction : renvoie directement le montant formaté avec 2 décimales sans avertissement ni erreur ESLint
function formatAmount(cents) {
  return (cents / 100).toFixed(2);
}

function receiptText({ totalCents, balanceCents }) {
  let text = `Total payé : ${formatAmount(totalCents)} TND. Solde restant : ${formatAmount(balanceCents)} TND.`;
  if (balanceCents < LOW_BALANCE_CENTS) {
    text += ' Solde faible.';
  }
  return text;
}

module.exports = { formatAmount, receiptText };
