import type { Rental, UnsentContract } from "@/components/admin/types";

/**
 * What needs a person, derived from the overview payload.
 *
 * Pure on purpose. This is the load-bearing piece of the console: the band it
 * feeds is the first thing on the screen, and an empty band is read as "there
 * is nothing to do". A dashboard that says that while a car sits blocked is
 * worse than the one it replaced, which at least never claimed to be complete.
 * Being a plain function over plain data is what lets that promise be tested
 * without a database, a browser or a signed-in session.
 *
 * Three sources, in a fixed order of consequence:
 *
 *   0. problem  TWINT payments are not read, or no email can be sent: first,
 *               because everything below may then be wrong or incomplete.
 *   1. return   a renter has handed the car back and nobody has confirmed it.
 *               The car stays `rented` until somebody does, so this is the
 *               only item that is actively costing the business a vehicle.
 *   2. ending   a rental runs out inside 24 hours, or already has.
 *   3. mail     a contract exists whose email never left.
 *   4. payment  TWINT payments the system would not book (lib/payments).
 *   5. balance  rentals with money owed, a missing deposit, or weeks after an
 *               early return to decide (lib/payments/account.ts).
 */

export interface AttentionSource {
  rentals: Rental[];
  /** Absent on a deployment older than the field. Treated as empty rather
   *  than as an error: losing one row beats the Overview throwing. */
  unsentContracts?: UnsentContract[];
  /** Absent before the fines feature, and treated as nothing waiting. */
  fineAttention?: { review: number; proof: number; overdue: number };
  /** Absent before the payments feature, and treated as nothing waiting. */
  paymentReview?: number;
  /** From lib/payments/health.ts; absent before it. */
  paymentProblems?: string[];
  /** Rentals in "Offene Beträge"; absent before the rental account. */
  openBalances?: number;
}

export type AttentionKind = "return" | "ending" | "mail" | "fine" | "payment" | "balance" | "problem";

export interface AttentionItem {
  kind: AttentionKind;
  /** Stable across refetches, so React keeps the row rather than remounting
   *  it under somebody's cursor. */
  key: string;
  rentalId?: string;
  contractId?: string;
  contractNumber?: string;
  customerName: string;
  carPlate?: string;
  carModel?: string;
  /** The moment the row is about — returned at, or due at. */
  at?: string;
  /** Which problem ("CANNOT_SEND"). */
  problem?: string;
  /** How many fines the row stands for. */
  count?: number;
}

/** Rentals ending within this window are worth surfacing. */
export const ENDING_SOON_MS = 24 * 60 * 60 * 1000;

export function attentionItems(
  source: AttentionSource,
  now: Date = new Date()
): AttentionItem[] {
  const returns: AttentionItem[] = [];
  const endings: AttentionItem[] = [];

  for (const rental of source.rentals) {
    if (rental.returnSubmittedAt) {
      returns.push({
        kind: "return",
        key: `return:${rental.id}`,
        rentalId: rental.id,
        customerName: rental.customerName,
        carPlate: rental.carPlate,
        carModel: rental.carModel,
        at: rental.returnSubmittedAt,
      });
      // Deliberately not also counted as "ending". Both can be true of one
      // rental, and reporting it twice makes one job look like two — while
      // the return is the row that carries an action.
      continue;
    }

    // A running weekly rental is never "ending": it runs until the car is back.
    if (rental.endAt === null) continue;
    const endsAt = Date.parse(rental.endAt);
    if (!Number.isFinite(endsAt)) continue;
    // No lower bound: a rental that ran out yesterday is more urgent than one
    // running out tonight, never less.
    if (endsAt - now.getTime() <= ENDING_SOON_MS) {
      endings.push({
        kind: "ending",
        key: `ending:${rental.id}`,
        rentalId: rental.id,
        customerName: rental.customerName,
        carPlate: rental.carPlate,
        carModel: rental.carModel,
        at: rental.endAt,
      });
    }
  }

  const mail: AttentionItem[] = (source.unsentContracts ?? []).map((contract) => ({
    kind: "mail",
    key: `mail:${contract.id}`,
    contractId: contract.id,
    contractNumber: contract.contractNumber,
    customerName: contract.customerName,
    at: contract.signedAt,
  }));

  const fines = source.fineAttention;
  const fineCount = fines ? fines.review + fines.proof + fines.overdue : 0;
  const fine: AttentionItem[] =
    fineCount > 0 ? [{ kind: "fine", key: "fine:waiting", customerName: "", count: fineCount }] : [];

  const paymentCount = source.paymentReview ?? 0;
  const payment: AttentionItem[] =
    paymentCount > 0 ? [{ kind: "payment", key: "payment:waiting", customerName: "", count: paymentCount }] : [];

  const balanceCount = source.openBalances ?? 0;
  const balance: AttentionItem[] =
    balanceCount > 0 ? [{ kind: "balance", key: "balance:owed", customerName: "", count: balanceCount }] : [];

  const problems: AttentionItem[] = (source.paymentProblems ?? []).map((problem) => ({
    kind: "problem",
    key: `problem:${problem}`,
    customerName: "",
    problem,
  }));

  return [...problems, ...returns, ...endings, ...mail, ...fine, ...payment, ...balance];
}
