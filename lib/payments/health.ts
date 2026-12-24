/**
 * Is every payment coming in? What the payments page and the Overview say
 * about it, and the monthly totals to compare with TWINT's portal.
 */

import type { PrismaClient } from "@/generated/prisma/client";

/** The job runs at 05:00 and 16:00 UTC, up to an hour late: 14 hours apart at
 *  most. Past this a run is missing. */
const STALE_MS = 18 * 3_600_000;

export type PaymentProblem = "READ_FAILED" | "READ_STALE" | "MAILS_FAILED" | "CANNOT_SEND";

export interface PaymentMonthTotal {
  /** "2026-12" */
  month: string;
  count: number;
  amountCents: number;
  /** How many of them still wait for the office. */
  reviewCount: number;
}

export interface PaymentHealth {
  /** null for a company whose payments the job does not read. */
  lastReadAt: string | null;
  problems: PaymentProblem[];
  /** TWINT payments per Zurich month, newest first. */
  months: PaymentMonthTotal[];
}

export async function paymentProblems(
  client: PrismaClient,
  organisationId: string,
  now: Date
): Promise<Pick<PaymentHealth, "lastReadAt" | "problems">> {
  const [latest, lastRead] = await Promise.all([
    client.paymentRun.findFirst({ where: { organisationId }, orderBy: { at: "desc" } }),
    client.paymentRun.findFirst({ where: { organisationId, readError: null }, orderBy: { at: "desc" }, select: { at: true } }),
  ]);
  if (!latest) return { lastReadAt: null, problems: [] };
  const problems: PaymentProblem[] = [];
  if (latest.readError) problems.push("READ_FAILED");
  else if (now.getTime() - latest.at.getTime() > STALE_MS) problems.push("READ_STALE");
  if (latest.failedMails > 0) problems.push("MAILS_FAILED");
  if (latest.mailError) problems.push("CANNOT_SEND");
  return { lastReadAt: lastRead?.at.toISOString() ?? null, problems };
}

const zurichYearMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit" });

/** "2026-12", by the calendar in Zurich. */
export const zurichMonth = (at: Date): string => zurichYearMonth.format(at).slice(0, 7);

export async function paymentHealth(client: PrismaClient, organisationId: string, now: Date): Promise<PaymentHealth> {
  const [state, payments] = await Promise.all([
    paymentProblems(client, organisationId, now),
    // Ignored ones too: TWINT's portal counts them as well.
    client.payment.findMany({ where: { organisationId, method: "TWINT" }, select: { paidAt: true, amountCents: true, status: true } }),
  ]);
  const months = new Map<string, PaymentMonthTotal>();
  for (const p of payments) {
    const month = zurichMonth(p.paidAt);
    const row = months.get(month) ?? { month, count: 0, amountCents: 0, reviewCount: 0 };
    row.count += 1;
    row.amountCents += p.amountCents;
    if (p.status === "NEEDS_REVIEW") row.reviewCount += 1;
    months.set(month, row);
  }
  return { ...state, months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)) };
}
