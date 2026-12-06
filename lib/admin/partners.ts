import { z } from "zod";
import { isValidCompanySlug } from "@/lib/company/slug";
import { newUserSchema } from "@/lib/admin/users";

/**
 * Creating a partner company from Konten (15.11.2026). Only what a partner
 * needs before its owner signs in: the name renters see, the registered name
 * that rents the car out (the lessor on the contract), its short name in
 * links, and the office address its renters' mails go out under (without it
 * no mail goes out in its name). The owner fills in the rest under Firma.
 */

/** Required, one line: these end up in mail headers and on the contract. */
const requiredLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n]/.test(value), "one line");

export const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]{2,}$/;

/**
 * The Swiss company number (UID), as the lessor's contracts and police letters
 * print it (06.12.2026). Typed any common way — "CHE-123.456.789",
 * "CHE123456789", "che 123 456 789 MWST" — and stored in the register's own
 * spelling, "CHE-123.456.789". Null when it is not a UID.
 */
export function normaliseUid(input: string): string | null {
  const match = /^CHE[\s.-]*(\d{3})[\s.]*(\d{3})[\s.]*(\d{3})(?:\s*(?:MWST|TVA|IVA|VAT))?$/i.exec(input.trim());
  return match ? `CHE-${match[1]}.${match[2]}.${match[3]}` : null;
}

/**
 * The register's check digit (eCH-0097, modulo 11): catches a mistyped digit
 * before it ends up on every contract. CHE-199.884.159 (Rigitrade AG) passes.
 */
export function uidCheckDigitOk(uid: string): boolean {
  const digits = uid.replace(/\D/g, "");
  if (digits.length !== 9) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4];
  const sum = weights.reduce((total, weight, i) => total + weight * Number(digits[i]), 0);
  const check = 11 - (sum % 11);
  if (check === 10) return false;
  return (check === 11 ? 0 : check) === Number(digits[8]);
}

/** What is wrong with a UID as typed, for a message by the field; null when fine. */
export function uidProblem(input: string): "empty" | "format" | "checkDigit" | null {
  if (!input.trim()) return "empty";
  const uid = normaliseUid(input);
  if (!uid) return "format";
  return uidCheckDigitOk(uid) ? null : "checkDigit";
}

const uid = z
  .string()
  .transform((value) => normaliseUid(value) ?? value)
  .refine((value) => uidProblem(value) === null, "uid");

/**
 * What is wrong with a username as typed, most helpful first, so the form can
 * say "no spaces" instead of repeating the whole rule; null when it is fine.
 * Capitals are not a problem: the server lower-cases a username (users.ts).
 */
export function usernameProblem(input: string): "empty" | "space" | "characters" | "length" | null {
  const value = input.trim().toLowerCase();
  if (!value) return "empty";
  if (/\s/.test(value)) return "space";
  if (/[^a-z0-9._-]/.test(value)) return "characters";
  if (value.length < 3 || value.length > 32) return "length";
  return null;
}

/** "BOULIFA Fouad" → "boulifa.fouad": a valid username from a person's name, to start from. */
export function suggestUsername(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 32)
    .replace(/[.]+$/g, "");
}

export const newPartnerSchema = z
  .object({
    brandName: requiredLine(60),
    legalName: requiredLine(120),
    uid,
    slug: z.string().trim().toLowerCase().refine(isValidCompanySlug, "slug"),
    officeEmail: z.string().trim().toLowerCase().max(200).refine((value) => EMAIL.test(value), "email"),
    owner: newUserSchema.pick({ displayName: true, username: true, password: true }).strict(),
  })
  .strict();

export type NewPartner = z.infer<typeof newPartnerSchema>;

/**
 * ZURIAUTO's owner corrects a partner, or switches it off and on (phase D,
 * 16.11.2026). The same rules as when it was created, every field optional.
 */
export const partnerChangeSchema = newPartnerSchema
  .omit({ owner: true })
  .partial()
  .extend({ disabled: z.boolean().optional() })
  .strict()
  .refine((change) => Object.keys(change).length > 0, "nothing to change");

export type PartnerChange = z.infer<typeof partnerChangeSchema>;
