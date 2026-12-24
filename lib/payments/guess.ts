/**
 * The site's guess for a payment that waits: somebody else paid ("Ahmed", for
 * Ibo), or the amount is no single week's.
 *
 * The plate says which rental, the amount says which week: the oldest open
 * one that costs exactly this much and was due by then — else the oldest open
 * weeks in a row that together cost exactly this much. Only a guess, so the
 * office confirms it with one click.
 *
 * Worked out when it is read, never stored: a week paid in the meantime must
 * not be proposed. Several waiting payments of one rental get one week each,
 * the oldest payment the oldest week.
 */

import type { PrismaClient } from "@/generated/prisma/client";
import { OPEN_CHARGE, PAY_AHEAD_MS, PICKUP_WINDOW } from "./twint/decide";

export interface PaymentGuess {
  rentalId: string;
  chargeId: string;
  weekNumber: number;
  /** Set when the payment probably paid several weeks. */
  extraChargeIds: string[];
  /** Every week guessed, the first one first. */
  weekNumbers: number[];
  renterName: string;
  plate: string;
}

export async function paymentGuesses(client: PrismaClient, organisationId: string): Promise<Map<string, PaymentGuess>> {
  const waiting = await client.payment.findMany({
    where: { organisationId, status: "NEEDS_REVIEW", reviewReason: { in: ["PAYER_MISMATCH", "AMOUNT_MISMATCH"] }, rentalId: { not: null } },
    orderBy: { paidAt: "asc" },
    select: { id: true, rentalId: true, amountCents: true, paidAt: true },
  });
  if (waiting.length === 0) return new Map();

  const rentals = await client.rental.findMany({
    where: { organisationId, id: { in: [...new Set(waiting.map((p) => p.rentalId!))] } },
    select: {
      id: true,
      depositCents: true,
      car: { select: { plate: true } },
      customer: { select: { firstName: true, lastName: true } },
      contracts: { where: { kind: "PICKUP" }, orderBy: { signedAt: "asc" }, take: 1, select: { signedAt: true } },
      payments: { where: { status: "BOOKED" }, select: { depositCents: true } },
      charges: {
        where: { status: { in: [...OPEN_CHARGE] }, weekNumber: { gte: 1 } },
        orderBy: { dueDate: "asc" },
        select: { id: true, weekNumber: true, amountCents: true, dueDate: true },
      },
    },
  });
  const byId = new Map(rentals.map((r) => [r.id, r]));

  const guesses = new Map<string, PaymentGuess>();
  const taken = new Set<string>();
  for (const payment of waiting) {
    const rental = byId.get(payment.rentalId!);
    if (!rental) continue;
    // Around the pickup the same amount may be the deposit: no guess.
    const outstanding = rental.depositCents - rental.payments.reduce((sum, p) => sum + p.depositCents, 0);
    const pickupAt = rental.contracts[0]?.signedAt;
    const sincePickup = pickupAt ? payment.paidAt.getTime() - pickupAt.getTime() : null;
    if (
      outstanding === payment.amountCents &&
      sincePickup !== null &&
      sincePickup >= -PICKUP_WINDOW.beforeMs &&
      sincePickup <= PICKUP_WINDOW.afterMs
    ) {
      continue;
    }
    const open = rental.charges.filter(
      (c) => !taken.has(c.id) && c.dueDate.getTime() <= payment.paidAt.getTime() + PAY_AHEAD_MS
    );
    const single = open.find((c) => c.amountCents === payment.amountCents);
    const weeks = single ? [single] : severalWeeks(open, payment.amountCents, outstanding);
    const [week, ...extra] = weeks;
    if (!week) continue;
    for (const w of weeks) taken.add(w.id);
    guesses.set(payment.id, {
      rentalId: rental.id,
      chargeId: week.id,
      weekNumber: week.weekNumber,
      extraChargeIds: extra.map((w) => w.id),
      weekNumbers: weeks.map((w) => w.weekNumber),
      renterName: `${rental.customer.firstName} ${rental.customer.lastName}`,
      plate: rental.car.plate,
    });
  }
  return guesses;
}

/** The oldest weeks in a row that add up to the amount; none when the deposit
 *  and some of them would add up to it as well. */
function severalWeeks<T extends { amountCents: number }>(open: T[], amountCents: number, depositCents: number): T[] {
  let sum = 0;
  let depositFits = false;
  for (let i = 0; i < open.length && sum < amountCents; i += 1) {
    sum += open[i].amountCents;
    if (depositCents > 0 && sum + depositCents === amountCents) depositFits = true;
    if (sum === amountCents) return depositFits ? [] : open.slice(0, i + 1);
  }
  return [];
}
