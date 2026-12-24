import type { AdminLanguage } from "@/lib/admin/labels";
import type { Labels } from "@/components/admin/types";
import { zurichDay } from "@/components/admin/format";
import type { PaymentRow } from "@/lib/payments/queries";

/** "16.11.–23.11." — a week falls due on the day it begins. */
export function weekSpan(dueDate: string): string {
  const [d, m, y] = zurichDay(dueDate).split(".").map(Number);
  // Counted in calendar days, so a clock change cannot move the end.
  const end = new Date(Date.UTC(y, m - 1, d + 7));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d)}.${two(m)}.–${two(end.getUTCDate())}.${two(end.getUTCMonth() + 1)}.`;
}

/** "2026-12" as "Dezember 2026". */
export function monthName(month: string, language: AdminLanguage): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1, 1)).toLocaleDateString(language === "de" ? "de-CH" : "en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** A payment from before the system, kept to look up and nothing else. */
export const isHistory = (row: Pick<PaymentRow, "status" | "reviewReason">) =>
  row.status === "IGNORED" && row.reviewReason === "BEFORE_CUTOVER";

/** "Vermutung: Anna Meier, ZH 513 925, Woche 3". */
export function guessText(guess: NonNullable<PaymentRow["guess"]>, P: Labels["payments"]): string {
  return P.guess
    .replace("{name}", () => guess.renterName)
    .replace("{plate}", () => guess.plate)
    .replace("{n}", guess.weekNumbers.join(", "));
}

/** "Woche 3", "Kaution + Woche 1", "Restbetrag nach Rückgabe" — what a booked payment paid. */
export function purposeText(row: Pick<PaymentRow, "purpose" | "weekNumbers">, P: Labels["payments"]): string | null {
  const week = row.weekNumbers.join(", ");
  switch (row.purpose) {
    case "week":
      return P.purposeWeek.replace("{n}", week);
    case "deposit+week":
      return P.purposeDepositWeek.replace("{n}", week);
    case "deposit":
      return P.purposeDeposit;
    case "return-balance":
      return P.purposeReturnBalance;
    case "credit":
      return P.purposeCredit;
    default:
      return null;
  }
}
