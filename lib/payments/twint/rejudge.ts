/**
 * Payments that waited because the payer was not recognised, asked again.
 *
 * What is known can change after an email was read: a renter's record is
 * completed, or a rule is added. Oldest first, so the oldest payment gets the
 * oldest week. A payment the office has already touched (booked and undone,
 * ignored and reopened) is theirs, and is never booked by itself again.
 */

import type { PrismaClient } from "@/generated/prisma/client";
import { bookPayment } from "../book";
import { decidePayment } from "./decide";
import { gatherEvidence } from "./evidence";

export async function rejudgeWaiting(client: PrismaClient, organisationId: string): Promise<number> {
  const waiting = await client.payment.findMany({
    where: {
      organisationId,
      method: "TWINT",
      status: "NEEDS_REVIEW",
      reviewReason: "PAYER_MISMATCH",
      events: { none: { type: { in: ["payment.booked", "payment.credited", "payment.ignored", "payment.undone", "payment.reopened"] } } },
    },
    orderBy: { paidAt: "asc" },
  });
  let booked = 0;
  for (const payment of waiting) {
    try {
      const decision = decidePayment(await gatherEvidence(client, organisationId, payment));
      if (decision.status !== "BOOKED") continue;
      const done = await client.$transaction((tx) =>
        bookPayment(tx, {
          paymentId: payment.id,
          rentalId: decision.rentalId,
          chargeId: decision.chargeId,
          depositCents: decision.depositCents,
          matchedBy: decision.matchedBy,
          paidAt: payment.paidAt,
          actor: null,
        })
      );
      if (done) booked += 1;
    } catch (error) {
      console.error(`[twint] payment ${payment.id} could not be judged again:`, error);
    }
  }
  return booked;
}
