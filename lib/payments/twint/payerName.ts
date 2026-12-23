/**
 * Did the payer type this renter's family name?
 *
 * Since November 2026 TWINT's emails carry no email or phone, only the name
 * the payer typed. Every part of the family name must be there, in any order
 * and spelling of accents: "Ibrahim KANTE DIANE" is Kante Diane, "Kante" is
 * not. A first name alone is never enough.
 */

const words = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

export function typedFamilyName(lastName: string, payerName: string | null): boolean {
  const family = words(lastName);
  if (!payerName || family.join("").length < 3) return false;
  const typed = new Set(words(payerName));
  return family.every((word) => typed.has(word));
}
