/**
 * What the payments screen reads. Shapes are plain JSON for the client.
 */

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { purposeOf, weeksOf, type PaymentPurpose } from "./account";
import { paymentGuesses, type PaymentGuess } from "./guess";
import { zurichMonth } from "./health";
import { OPEN_CHARGE } from "./twint/decide";

export type PaymentTab = "review" | "booked" | "all" | "history";

const STATUS_OF: Record<PaymentTab, ("BOOKED" | "NEEDS_REVIEW" | "IGNORED")[]> = {
  review: ["NEEDS_REVIEW"],
  booked: ["BOOKED"],
  all: ["NEEDS_REVIEW", "BOOKED", "IGNORED"],
  history: ["IGNORED"],
};

export interface PaymentRow {
  id: string;
  /** The rental it was booked to, or proposed for. */
  rentalId: string | null;
  status: string;
  reviewReason: string | null;
  paidAt: string;
  amountCents: number;
  payerName: string | null;
  message: string | null;
  plate: string | null;
  renterName: string | null;
  weekNumber: number | null;
  /** Every week a booked payment paid, the first one first. */
  weekNumbers: number[];
  /** TWINT, or how the office recorded it: CASH, CARD, BANK. */
  method: string;
  /** The part that paid the deposit. */
  depositCents: number;
  /** What a booked payment paid ("Wofür"); null while it waits or was ignored. */
  purpose: PaymentPurpose | null;
  /** What a waiting payment probably paid; the office confirms it. */
  guess: PaymentGuess | null;
}

const rowInclude = {
  rental: { select: { car: { select: { plate: true } }, customer: { select: { firstName: true, lastName: true } } } },
  charge: { select: { weekNumber: true } },
} as const;

export async function paymentList(
  client: PrismaClient,
  organisationId: string,
  tab: PaymentTab
): Promise<PaymentRow[]> {
  const payments = await client.payment.findMany({
    where: {
      organisationId,
      status: { in: STATUS_OF[tab] },
      ...(tab === "history" ? { reviewReason: "BEFORE_CUTOVER" as const } : {}),
    },
    orderBy: { paidAt: "desc" },
    take: 200,
    include: rowInclude,
  });
  const guesses = tab === "booked" ? new Map<string, PaymentGuess>() : await paymentGuesses(client, organisationId);
  return paymentRows(client, payments, guesses);
}

/**
 * Every TWINT payment of one Zurich month ("2026-12"), newest first, whatever
 * became of it: the lines behind that month's total in `paymentHealth`.
 */
export async function paymentsOfMonth(
  client: PrismaClient,
  organisationId: string,
  month: string
): Promise<PaymentRow[]> {
  const [year, number] = month.split("-").map(Number);
  // A day wider than the month in UTC, then cut by the Zurich calendar.
  const near = await client.payment.findMany({
    where: {
      organisationId,
      method: "TWINT",
      paidAt: { gte: new Date(Date.UTC(year, number - 1, 0)), lt: new Date(Date.UTC(year, number, 2)) },
    },
    orderBy: { paidAt: "desc" },
    include: rowInclude,
  });
  return paymentRows(client, near.filter((p) => zurichMonth(p.paidAt) === month), new Map());
}

async function paymentRows(
  client: PrismaClient,
  payments: Prisma.PaymentGetPayload<{ include: typeof rowInclude }>[],
  guesses: Map<string, PaymentGuess>
): Promise<PaymentRow[]> {
  const numbers = await weekNumbersOf(client, payments);
  return payments.map((p) => ({
    id: p.id,
    rentalId: p.rentalId,
    status: p.status,
    reviewReason: p.reviewReason,
    paidAt: p.paidAt.toISOString(),
    amountCents: p.amountCents,
    payerName: p.payerName,
    message: p.message,
    plate: p.rental?.car.plate ?? null,
    renterName: p.rental ? `${p.rental.customer.firstName} ${p.rental.customer.lastName}` : null,
    weekNumber: p.charge?.weekNumber ?? null,
    weekNumbers: numbers(p),
    method: p.method,
    depositCents: p.depositCents,
    purpose: purposeOf(p, p.charge?.weekNumber ?? null),
    guess: guesses.get(p.id) ?? null,
  }));
}

/** The week numbers behind each payment, in one query. */
async function weekNumbersOf(
  client: PrismaClient,
  payments: { chargeId: string | null; extraChargeIds: string[] }[]
): Promise<(payment: { chargeId: string | null; extraChargeIds: string[] }) => number[]> {
  const ids = payments.flatMap(weeksOf);
  const charges = ids.length
    ? await client.charge.findMany({ where: { id: { in: ids } }, select: { id: true, weekNumber: true } })
    : [];
  const numberOf = new Map(charges.map((c) => [c.id, c.weekNumber]));
  return (payment) => weeksOf(payment).flatMap((id) => numberOf.get(id) ?? []);
}

/** What the Overview counts: payments to book, and TWINT emails nothing was booked from. */
export async function paymentReviewCount(client: PrismaClient, organisationId: string): Promise<number> {
  const [payments, issues] = await Promise.all([
    client.payment.count({ where: { organisationId, status: "NEEDS_REVIEW" } }),
    client.paymentMailIssue.count({ where: { organisationId, resolvedAt: null } }),
  ]);
  return payments + issues;
}

export interface PaymentMailIssueRow {
  id: string;
  reason: string;
  detail: string | null;
  subject: string | null;
  receivedAt: string | null;
}

/** The TWINT emails the office has not marked done yet, newest first. */
export async function paymentMailIssues(
  client: PrismaClient,
  organisationId: string
): Promise<PaymentMailIssueRow[]> {
  const issues = await client.paymentMailIssue.findMany({
    where: { organisationId, resolvedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return issues.map((issue) => ({
    id: issue.id,
    reason: issue.reason,
    detail: issue.detail,
    subject: issue.subject,
    receivedAt: issue.receivedAt?.toISOString() ?? null,
  }));
}

export interface PaymentChoice {
  rentalId: string;
  renterName: string;
  plate: string;
  carModel: string;
  startAt: string;
  status: string;
  isCandidate: boolean;
  /** The deposit agreed, and what booked payments have carried of it. */
  depositCents: number;
  depositReceivedCents: number;
  openCharges: { id: string; weekNumber: number; amountCents: number; status: string; dueDate: string }[];
}

export interface PaymentDetailData extends PaymentRow {
  externalId: string;
  payerEmail: string | null;
  payerPhone: string | null;
  matchedBy: string | null;
  choices: PaymentChoice[];
  events: { type: string; actorName: string | null; createdAt: string; payload: unknown }[];
}

const RUNNING = ["ACTIVE", "EXTENSION_REQUESTED", "RETURN_SUBMITTED"] as const;
/** How many finished rentals the office can choose from, newest first. */
const RECENTLY_ENDED = 15;

export async function paymentDetail(client: PrismaClient, id: string): Promise<PaymentDetailData | null> {
  const p = await client.payment.findUnique({
    where: { id },
    include: { ...rowInclude, events: { orderBy: { createdAt: "asc" } } },
  });
  if (!p) return null;

  const pinned = [...p.candidates, ...(p.rentalId ? [p.rentalId] : [])];
  // The latest finished rentals too: a balance is often paid after the car is
  // back, from an account the system does not know, and then no rule names a
  // candidate — without these the office could only ignore the payment.
  const recentlyEnded = await client.rental.findMany({
    where: { organisationId: p.organisationId, status: "COMPLETED" },
    orderBy: { endAt: "desc" },
    take: RECENTLY_ENDED,
    select: { id: true },
  });
  const rentals = await client.rental.findMany({
    where: {
      organisationId: p.organisationId,
      OR: [
        { id: { in: [...pinned, ...recentlyEnded.map((r) => r.id)] } },
        { status: { in: [...RUNNING] } },
      ],
    },
    orderBy: { startAt: "desc" },
    include: {
      car: { select: { plate: true, model: true } },
      customer: { select: { firstName: true, lastName: true } },
      charges: { where: { status: { in: [...OPEN_CHARGE] } }, orderBy: { weekNumber: "asc" } },
      payments: { where: { status: "BOOKED" }, select: { depositCents: true } },
    },
  });
  const choices: PaymentChoice[] = rentals
    .map((r) => ({
      rentalId: r.id,
      renterName: `${r.customer.firstName} ${r.customer.lastName}`,
      plate: r.car.plate,
      carModel: r.car.model,
      startAt: r.startAt.toISOString(),
      status: r.status,
      isCandidate: pinned.includes(r.id),
      depositCents: r.depositCents,
      depositReceivedCents: r.payments.reduce((sum, payment) => sum + payment.depositCents, 0),
      openCharges: r.charges.map((c) => ({
        id: c.id,
        weekNumber: c.weekNumber,
        amountCents: c.amountCents,
        status: c.status,
        dueDate: c.dueDate.toISOString(),
      })),
    }))
    .sort((a, b) => Number(b.isCandidate) - Number(a.isCandidate));

  return {
    id: p.id,
    rentalId: p.rentalId,
    status: p.status,
    reviewReason: p.reviewReason,
    paidAt: p.paidAt.toISOString(),
    amountCents: p.amountCents,
    payerName: p.payerName,
    message: p.message,
    plate: p.rental?.car.plate ?? null,
    renterName: p.rental ? `${p.rental.customer.firstName} ${p.rental.customer.lastName}` : null,
    weekNumber: p.charge?.weekNumber ?? null,
    weekNumbers: (await weekNumbersOf(client, [p]))(p),
    method: p.method,
    depositCents: p.depositCents,
    purpose: purposeOf(p, p.charge?.weekNumber ?? null),
    guess: p.status === "NEEDS_REVIEW" ? ((await paymentGuesses(client, p.organisationId)).get(p.id) ?? null) : null,
    externalId: p.externalId,
    payerEmail: p.payerEmail,
    payerPhone: p.payerPhone,
    matchedBy: p.matchedBy,
    choices,
    events: p.events.map((e) => ({
      type: e.type,
      actorName: e.actorName,
      createdAt: e.createdAt.toISOString(),
      payload: e.payload,
    })),
  };
}
