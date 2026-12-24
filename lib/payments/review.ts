/**
 * The "To review" screen: every waiting payment under its renter, next to the
 * weeks that are still open and what is already booked, so the office can go
 * through them renter by renter.
 *
 * Plain JSON for the client. The weeks are the ones owed (isOwedAfterReturn),
 * and those beginning within the next days, because rent is often paid a
 * little ahead.
 */

import type { PrismaClient } from "@/generated/prisma/client";
import { isOwedAfterReturn } from "@/lib/rental/passes";
import { weeksOf } from "./account";
import { CLOSE_EVENTS, closedAtOf } from "./afterClose";
import { paymentGuesses } from "./guess";
import { OPEN_CHARGE } from "./twint/decide";

const AHEAD_MS = 14 * 24 * 3_600_000;
const BOOKED_SINCE_MS = 60 * 24 * 3_600_000;

export interface ReviewWeek {
  chargeId: string;
  /** 0 = the balance declared at the return. */
  weekNumber: number;
  dueDate: string;
  amountCents: number;
}

export interface ReviewPayment {
  id: string;
  paidAt: string;
  amountCents: number;
  payerName: string | null;
  message: string | null;
  reviewReason: string | null;
  /** The weeks the site would book it to; empty when it cannot tell. */
  suggested: string[];
}

export interface ReviewBooked {
  id: string;
  paidAt: string;
  amountCents: number;
  method: string;
  payerName: string | null;
  depositCents: number;
  weeks: ReviewWeek[];
  /** Booked by the site itself, not by the office. */
  automatic: boolean;
}

export interface ReviewGroup {
  /** null: payments no single rental was found for. */
  rentalId: string | null;
  renterName: string | null;
  plate: string | null;
  closed: boolean;
  depositOutstandingCents: number;
  weeks: ReviewWeek[];
  waiting: ReviewPayment[];
  booked: ReviewBooked[];
}

export async function paymentReview(client: PrismaClient, organisationId: string, now: Date): Promise<ReviewGroup[]> {
  const payments = await client.payment.findMany({
    where: {
      organisationId,
      OR: [
        { status: "NEEDS_REVIEW" },
        { status: "BOOKED", rentalId: { not: null }, paidAt: { gte: new Date(now.getTime() - BOOKED_SINCE_MS) } },
      ],
    },
    orderBy: { paidAt: "asc" },
  });
  const rentalOf = (p: (typeof payments)[number]) => p.rentalId ?? (p.candidates.length === 1 ? p.candidates[0] : null);
  const [guesses, rentals] = await Promise.all([
    paymentGuesses(client, organisationId),
    client.rental.findMany({
      where: { organisationId, id: { in: [...new Set(payments.flatMap((p) => rentalOf(p) ?? []))] } },
      select: {
        id: true,
        status: true,
        depositCents: true,
        car: { select: { plate: true } },
        customer: { select: { firstName: true, lastName: true } },
        charges: { orderBy: { dueDate: "asc" } },
        payments: { where: { status: "BOOKED" }, select: { depositCents: true } },
        events: { where: { type: { in: CLOSE_EVENTS } }, select: { type: true, createdAt: true } },
      },
    }),
  ]);

  const groups = new Map<string, ReviewGroup>();
  const chargeOf = new Map<string, ReviewWeek>();
  for (const r of rentals) {
    const closedAt = closedAtOf(r.events);
    const week = (c: (typeof r.charges)[number]): ReviewWeek => ({
      chargeId: c.id,
      weekNumber: c.weekNumber,
      dueDate: c.dueDate.toISOString(),
      amountCents: c.amountCents,
    });
    for (const c of r.charges) chargeOf.set(c.id, week(c));
    groups.set(r.id, {
      rentalId: r.id,
      renterName: `${r.customer.firstName} ${r.customer.lastName}`.trim(),
      plate: r.car.plate,
      closed: r.status === "COMPLETED",
      depositOutstandingCents: Math.max(0, r.depositCents - r.payments.reduce((sum, p) => sum + p.depositCents, 0)),
      weeks: r.charges
        .filter(
          (c) =>
            (OPEN_CHARGE as readonly string[]).includes(c.status) &&
            c.dueDate.getTime() <= now.getTime() + AHEAD_MS &&
            isOwedAfterReturn(c, closedAt)
        )
        .map(week),
      waiting: [],
      booked: [],
    });
  }

  const unknown: ReviewGroup = {
    rentalId: null,
    renterName: null,
    plate: null,
    closed: false,
    depositOutstandingCents: 0,
    weeks: [],
    waiting: [],
    booked: [],
  };
  for (const p of payments) {
    const group = groups.get(rentalOf(p) ?? "") ?? unknown;
    const row = { id: p.id, paidAt: p.paidAt.toISOString(), amountCents: p.amountCents, payerName: p.payerName };
    if (p.status === "NEEDS_REVIEW") {
      const guess = guesses.get(p.id);
      const listed = new Set(group.weeks.map((w) => w.chargeId));
      const suggested = guess ? [guess.chargeId, ...guess.extraChargeIds] : [];
      group.waiting.push({
        ...row,
        message: p.message,
        reviewReason: p.reviewReason,
        suggested: suggested.every((id) => listed.has(id)) ? suggested : [],
      });
    } else {
      group.booked.push({
        ...row,
        method: p.method,
        depositCents: p.depositCents,
        weeks: weeksOf(p).flatMap((id) => chargeOf.get(id) ?? []),
        automatic: p.matchedBy !== "office",
      });
    }
  }

  // What needs a click first: renters with waiting payments, by name; then
  // the payments without a renter; then the renters with nothing left to do.
  const byName = (a: ReviewGroup, b: ReviewGroup) => (a.renterName ?? "").localeCompare(b.renterName ?? "", "de");
  const all = [...groups.values()].sort(byName);
  return [
    ...all.filter((g) => g.waiting.length > 0),
    ...(unknown.waiting.length > 0 ? [unknown] : []),
    ...all.filter((g) => g.waiting.length === 0),
  ];
}
