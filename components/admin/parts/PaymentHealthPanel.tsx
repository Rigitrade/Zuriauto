"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { problemText } from "@/components/admin/overview/attentionText";
import { zurichTime } from "@/components/admin/format";
import { paymentCount } from "./PaymentMonth";
import { monthName } from "./paymentText";
import type { PaymentHealth } from "@/lib/payments/health";
import { formatChf } from "@/lib/rental/money";

/** The months shown here; the month page reaches the others. */
const SHOWN = 3;

/**
 * Whether every payment is coming in: when TWINT was last read, a button to
 * read it now, what is wrong, and the monthly totals to hold against TWINT's
 * portal. Not shown to a company whose TWINT the site does not read.
 */
export function PaymentHealthPanel({
  health,
  onChecked,
  onMonth,
}: {
  health: PaymentHealth;
  onChecked: () => Promise<void>;
  onMonth: (month: string) => void;
}) {
  const { L, language, write, busy } = useAdmin();
  const P = L.payments;
  const [checking, setChecking] = useState(false);
  if (!health.lastReadAt && health.problems.length === 0) return null;

  const check = async () => {
    setChecking(true);
    try {
      await write("/api/admin/payments/check/", { method: "POST" });
      await onChecked();
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="rounded-xl border border-[var(--admin-rule)] bg-[var(--admin-surface)] text-sm">
      {health.problems.length > 0 && (
        <div role="alert" className="rounded-t-xl border-b border-[var(--admin-rule)] bg-[var(--admin-crit-soft)] px-4 py-3">
          <ul className="space-y-1 font-medium text-[var(--admin-crit)]">
            {health.problems.map((problem) => (
              <li key={problem}>{problemText(problem, L)}</li>
            ))}
          </ul>
          <p className="mt-1">{P.problemAct}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span>
          {health.lastReadAt ? P.lastRead.replace("{t}", zurichTime(health.lastReadAt)) : P.neverRead}
          <span className="block text-xs text-[var(--admin-muted)]">{P.readTwice}</span>
        </span>
        <button
          type="button"
          disabled={busy || checking}
          onClick={check}
          className="inline-flex h-9 items-center rounded-md border border-[var(--admin-rule-strong)] px-4 hover:bg-[var(--admin-sunk)] disabled:opacity-50"
        >
          {checking ? P.checking : P.checkNow}
        </button>
      </div>
      {health.months.length > 0 && (
        <div className="border-t border-[var(--admin-rule)]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3">
            <div>
              <h2 className="font-semibold tracking-tight">{P.monthsHeading}</h2>
              <p className="mt-0.5 text-xs text-[var(--admin-muted)]">{P.monthsIntro}</p>
            </div>
            {health.months.length > SHOWN && (
              <button
                type="button"
                onClick={() => onMonth(health.months[SHOWN].month)}
                className="text-[var(--admin-accent)] hover:underline"
              >
                {P.monthsOlder}
              </button>
            )}
          </div>
          <ul className="grid gap-px p-2 sm:grid-cols-3">
            {health.months.slice(0, SHOWN).map((m) => (
              <li key={m.month}>
                <button
                  type="button"
                  onClick={() => onMonth(m.month)}
                  className="group block w-full rounded-md px-2 py-2 text-left hover:bg-[var(--admin-sunk)]"
                >
                  <span className="flex items-center gap-1 text-[var(--admin-accent)] group-hover:underline">
                    {monthName(m.month, language)}
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="block text-base font-semibold tabular-nums">CHF {formatChf(m.amountCents)}</span>
                  <span className="block text-xs text-[var(--admin-muted)]">
                    {paymentCount(m.count, P)}
                    {m.reviewCount > 0 && (
                      <span className="font-medium text-[var(--admin-attn)]">, {P.monthToReview.replace("{n}", String(m.reviewCount))}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
