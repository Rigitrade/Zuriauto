/**
 * The email that asks the office to confirm payments.
 *
 * Sent after a mailbox run, once per payment: each payment that waits and has
 * not been announced is listed with the site's guess and a link. What was
 * announced is an event on the payment, written after the send, so an email
 * that failed goes out with the next run.
 */

import type { PrismaClient } from "@/generated/prisma/client";
import { labelsFor } from "@/lib/admin/labels";
import { loadCompanyIdentity } from "@/lib/company/load";
import { companyMail } from "@/lib/company/mailEnvelope";
import { sendMail, type LifecycleMailConfig } from "@/lib/rental/lifecycleMail";
import { formatChf } from "@/lib/rental/money";
import { recordPaymentEvent } from "./events";
import { paymentGuesses, type PaymentGuess } from "./guess";

const NOTICED = "payment.office-notified";

const day = new Intl.DateTimeFormat("de-CH", { timeZone: "Europe/Zurich", day: "2-digit", month: "2-digit", year: "numeric" });

export interface WaitingPayment {
  id: string;
  amountCents: number;
  paidAt: Date;
  payerName: string | null;
  message: string | null;
  reviewReason: string | null;
  guess: PaymentGuess | null;
}

export function waitingPaymentsMail(payments: WaitingPayment[], baseUrl: string): { subject: string; text: string } {
  const base = baseUrl.replace(/\/$/, "");
  const P = labelsFor("de").payments as unknown as Record<string, string>;
  const n = payments.length;
  return {
    subject: n === 1 ? "1 TWINT-Zahlung bitte bestätigen" : `${n} TWINT-Zahlungen bitte bestätigen`,
    text: [
      "Diese Zahlungen sind eingegangen, aber noch nicht verbucht:",
      "",
      ...payments.flatMap((p) => [
        `- CHF ${formatChf(p.amountCents)} am ${day.format(p.paidAt)}, bezahlt von «${p.payerName ?? "—"}»`,
        `  Nachricht: ${(p.message ?? "—").replace(/\s+/g, " ")}`,
        p.guess
          ? `  Vermutung: ${p.guess.renterName}, ${p.guess.plate}, Woche ${p.guess.weekNumbers.join(", ")}`
          : `  Grund: ${P[`reason${p.reviewReason}`] ?? p.reviewReason ?? "—"}`,
        `  ${base}/admin/payments/?tab=review&payment=${p.id}`,
        "",
      ]),
      "Alle auf einmal ansehen und bestätigen:",
      `${base}/admin/payments/?tab=review`,
      "",
      "Bis zur Bestätigung gilt die Woche als offen, und der Mieter kann eine Erinnerung erhalten.",
    ].join("\n"),
  };
}

export async function notifyWaitingPayments(deps: {
  client: PrismaClient;
  organisationId: string;
  mail: LifecycleMailConfig | null;
  baseUrl: string;
  send?: typeof sendMail;
}): Promise<number> {
  const { client, organisationId } = deps;
  const mail = deps.mail ? companyMail(deps.mail, await loadCompanyIdentity(client, organisationId)) : null;
  if (!mail) return 0;
  const waiting = await client.payment.findMany({
    where: { organisationId, status: "NEEDS_REVIEW", events: { none: { type: NOTICED } } },
    orderBy: { paidAt: "asc" },
    select: { id: true, amountCents: true, paidAt: true, payerName: true, message: true, reviewReason: true },
  });
  if (waiting.length === 0) return 0;
  const guesses = await paymentGuesses(client, organisationId);
  await (deps.send ?? sendMail)(mail, {
    to: mail.office,
    ...waitingPaymentsMail(waiting.map((p) => ({ ...p, guess: guesses.get(p.id) ?? null })), deps.baseUrl),
  });
  for (const payment of waiting) await recordPaymentEvent(client, payment.id, NOTICED, { to: mail.office });
  return waiting.length;
}
