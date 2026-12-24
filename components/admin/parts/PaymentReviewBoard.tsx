"use client";

import { useState } from "react";
import { Wallet } from "lucide-react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { zurichDay, zurichTime } from "@/components/admin/format";
import { weekSpan } from "@/components/admin/parts/paymentText";
import type { AccountSubject } from "@/components/admin/parts/RentalAccountDialog";
import type { Labels } from "@/components/admin/types";
import type { ReviewBooked, ReviewGroup, ReviewPayment, ReviewWeek } from "@/lib/payments/review";
import { formatChf } from "@/lib/rental/money";

/**
 * The waiting payments, renter by renter: tick the weeks a payment paid (the
 * site's suggestion is ticked already), see at once whether the sum is right,
 * confirm. What is booked already and what stays open stand next to it.
 */

const DEPOSIT = "deposit";

const weekName = (week: ReviewWeek, P: Labels["payments"]) =>
  week.weekNumber === 0 ? P.purposeReturnBalance : `${P.purposeWeek.replace("{n}", String(week.weekNumber))} · ${weekSpan(week.dueDate)}`;

export function PaymentReviewBoard({
  groups,
  onOpen,
  onOpenAccount,
  onChanged,
}: {
  groups: ReviewGroup[];
  onOpen: (paymentId: string) => void;
  onOpenAccount: (rental: AccountSubject) => void;
  onChanged: () => Promise<void>;
}) {
  const { L, write, busy } = useAdmin();
  const P = L.payments;
  /** What the office ticked, per payment; the suggestion until then. */
  const [ticked, setTicked] = useState<Record<string, string[]>>({});
  const [running, setRunning] = useState(false);

  const waiting = groups.flatMap((g) => g.waiting);
  const total = waiting.reduce((sum, p) => sum + p.amountCents, 0);

  /** Still possible: a week booked meanwhile is no longer ticked. */
  const chosen = (group: ReviewGroup, payment: ReviewPayment) => {
    const possible = new Set([...group.weeks.map((w) => w.chargeId), ...(group.depositOutstandingCents > 0 ? [DEPOSIT] : [])]);
    return (ticked[payment.id] ?? payment.suggested).filter((key) => possible.has(key));
  };
  const sumOf = (group: ReviewGroup, keys: string[]) =>
    group.weeks.filter((w) => keys.includes(w.chargeId)).reduce((sum, w) => sum + w.amountCents, 0) +
    (keys.includes(DEPOSIT) ? group.depositOutstandingCents : 0);
  const ready = (group: ReviewGroup, payment: ReviewPayment) => {
    const keys = chosen(group, payment);
    return keys.length > 0 && sumOf(group, keys) <= payment.amountCents;
  };
  const exact = (group: ReviewGroup, payment: ReviewPayment) =>
    ready(group, payment) && sumOf(group, chosen(group, payment)) === payment.amountCents;

  const book = (group: ReviewGroup, payment: ReviewPayment) => {
    const keys = chosen(group, payment);
    // In the order of the weeks, so the first one is the oldest.
    const [chargeId = null, ...extraChargeIds] = group.weeks.map((w) => w.chargeId).filter((id) => keys.includes(id));
    return write(`/api/admin/payments/${payment.id}/actions/`, {
      method: "POST",
      body: JSON.stringify({
        action: "book",
        rentalId: group.rentalId,
        chargeId,
        extraChargeIds,
        depositCents: keys.includes(DEPOSIT) ? group.depositOutstandingCents : 0,
      }),
    });
  };
  /** One after the other; stops at the first the server refuses. */
  const confirm = async (group: ReviewGroup, payments: ReviewPayment[]) => {
    setRunning(true);
    try {
      for (const payment of payments) if (!(await book(group, payment))) break;
      await onChanged();
    } finally {
      setRunning(false);
    }
  };
  const blocked = busy || running;

  const accent =
    "inline-flex h-9 items-center rounded-md bg-[var(--admin-accent)] px-4 text-sm text-[var(--admin-accent-ink)] disabled:opacity-50";
  const plain =
    "inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm hover:bg-[var(--admin-sunk)] disabled:opacity-50";

  const bookedText = (b: ReviewBooked) =>
    [
      ...b.weeks.map((w) => weekName(w, P)),
      ...(b.depositCents > 0 ? [P.purposeDeposit] : []),
      ...(b.weeks.length === 0 && b.depositCents === 0 ? [P.purposeCredit] : []),
    ].join(" + ");

  return (
    <div className="divide-y divide-[var(--admin-rule)]">
      <p className="px-4 py-3 text-sm">
        {waiting.length === 0 ? (
          <span className="font-medium text-[var(--admin-good)]">{P.boardDone}</span>
        ) : (
          <>
            <span className="font-medium">
              {P.boardLeft.replace("{n}", String(waiting.length)).replace("{x}", formatChf(total))}
            </span>
            <span className="text-[var(--admin-muted)]"> {P.boardHow}</span>
          </>
        )}
      </p>

      {groups.map((group) => {
        const taken = new Map<string, string>();
        for (const p of group.waiting) for (const key of chosen(group, p)) if (!taken.has(key)) taken.set(key, p.id);
        const fits = group.waiting.filter(
          (p) => exact(group, p) && chosen(group, p).every((key) => taken.get(key) === p.id)
        );
        const left = group.weeks.filter((w) => !taken.has(w.chargeId) && new Date(w.dueDate).getTime() <= Date.now());
        return (
          <section key={group.rentalId ?? "none"} className="px-4 py-4">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                {group.renterName ?? P.boardNoRenter}
                {group.plate && (
                  <span className="font-mono text-xs font-normal tabular-nums text-[var(--admin-muted)]">{group.plate}</span>
                )}
                {group.closed && (
                  <span className="rounded-full bg-[var(--admin-attn-soft)] px-2 py-0.5 text-xs font-medium text-[var(--admin-attn)]">
                    {P.owedReturned}
                  </span>
                )}
              </h2>
              <span className="flex flex-wrap gap-2">
                {fits.length > 1 && (
                  <button type="button" disabled={blocked} onClick={() => confirm(group, fits)} className={accent}>
                    {P.boardConfirmAll.replace("{n}", String(fits.length))}
                  </button>
                )}
                {group.rentalId && (
                  <button
                    type="button"
                    onClick={() => onOpenAccount({ id: group.rentalId!, customerName: group.renterName! })}
                    className={plain}
                  >
                    <Wallet className="h-4 w-4" aria-hidden="true" />
                    {L.account.button}
                  </button>
                )}
              </span>
            </header>

            {group.waiting.map((payment) => {
              const keys = chosen(group, payment);
              const sum = sumOf(group, keys);
              const clash = keys.some((key) => taken.get(key) !== payment.id);
              const toggle = (key: string) =>
                setTicked((all) => ({
                  ...all,
                  [payment.id]: keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key],
                }));
              const option = (key: string, name: string, cents: number) => {
                const on = keys.includes(key);
                const elsewhere = !on && taken.has(key);
                return (
                  <label
                    key={key}
                    className={`inline-flex min-h-9 items-center gap-2 rounded-md border px-3 py-1 text-sm tabular-nums ${
                      on
                        ? "border-[var(--admin-accent)] bg-[var(--admin-accent-soft)]"
                        : "border-[var(--admin-rule-strong)] bg-[var(--admin-surface)]"
                    } ${elsewhere ? "opacity-45" : "cursor-pointer"}`}
                  >
                    <input type="checkbox" checked={on} disabled={blocked || elsewhere} onChange={() => toggle(key)} />
                    {name} · CHF {formatChf(cents)}
                  </label>
                );
              };
              return (
                <article key={payment.id} className="mt-3 rounded-lg border border-[var(--admin-rule)] p-3">
                  <p className="text-sm">
                    <span className="font-semibold">CHF {formatChf(payment.amountCents)}</span>
                    <span className="text-[var(--admin-muted)]">
                      {" "}
                      · {zurichTime(payment.paidAt)} · {payment.payerName ?? "—"}
                    </span>
                    {payment.message && <span className="block text-xs text-[var(--admin-muted)]">{payment.message}</span>}
                    {payment.suggested.length === 0 && payment.reviewReason && (
                      <span className="block text-xs text-[var(--admin-crit)]">
                        {(P as Record<string, string>)[`reason${payment.reviewReason}`] ?? payment.reviewReason}
                      </span>
                    )}
                  </p>
                  {group.rentalId && (
                    <fieldset className="mt-2">
                      <legend className="mb-1 text-xs text-[var(--admin-muted)]">{P.boardPaidFor}</legend>
                      <div className="flex flex-wrap gap-2">
                        {group.weeks.map((w) => option(w.chargeId, weekName(w, P), w.amountCents))}
                        {group.depositOutstandingCents > 0 && option(DEPOSIT, P.purposeDeposit, group.depositOutstandingCents)}
                        {group.weeks.length === 0 && group.depositOutstandingCents === 0 && (
                          <span className="text-sm text-[var(--admin-muted)]">{P.boardNoWeeks}</span>
                        )}
                      </div>
                    </fieldset>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {group.rentalId && (
                      <button
                        type="button"
                        disabled={blocked || clash || !ready(group, payment)}
                        onClick={() => confirm(group, [payment])}
                        className={accent}
                      >
                        {P.confirmGuess}
                      </button>
                    )}
                    <button type="button" onClick={() => onOpen(payment.id)} className={plain}>
                      {group.rentalId ? P.boardOther : P.chooseRental}
                    </button>
                    {keys.length > 0 && (
                      <span
                        aria-live="polite"
                        className={`text-sm ${
                          sum === payment.amountCents
                            ? "text-[var(--admin-good)]"
                            : sum > payment.amountCents
                              ? "text-[var(--admin-crit)]"
                              : "text-[var(--admin-attn)]"
                        }`}
                      >
                        {sum === payment.amountCents
                          ? P.boardExact
                          : (sum > payment.amountCents ? P.boardTooMuch : P.boardRest).replace(
                              "{x}",
                              formatChf(Math.abs(payment.amountCents - sum))
                            )}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}

            {group.rentalId && left.length > 0 && (
              <p className="mt-3 text-sm text-[var(--admin-attn)]">
                {P.boardStillOpen} {left.map((w) => weekName(w, P)).join(", ")}
              </p>
            )}
            {group.booked.length > 0 && (
              <details className="mt-3 text-sm" open={group.waiting.length > 0}>
                <summary className="cursor-pointer text-[var(--admin-muted)]">
                  {P.boardBooked.replace("{n}", String(group.booked.length))}
                </summary>
                <ul className="mt-1">
                  {group.booked.map((b) => (
                    <li key={b.id}>
                      <button type="button" onClick={() => onOpen(b.id)} className="py-1 text-left tabular-nums hover:underline">
                        CHF {formatChf(b.amountCents)} · {zurichDay(b.paidAt)} → {bookedText(b)}
                        {b.automatic && <span className="text-[var(--admin-muted)]"> · {P.boardAutomatic}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        );
      })}
    </div>
  );
}
