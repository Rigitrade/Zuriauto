"use client";

import { useState } from "react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { problemText } from "@/components/admin/overview/attentionText";
import { zurichTime } from "@/components/admin/format";
import { monthName } from "./paymentText";
import type { PaymentHealth } from "@/lib/payments/health";
import { formatChf } from "@/lib/rental/money";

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
  const { L, write, busy } = useAdmin();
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
        <details className="border-t border-[var(--admin-rule)] px-4 py-3">
          <summary className="cursor-pointer text-[var(--admin-muted)]">{P.monthsHeading}</summary>
          <p className="mt-2 text-[var(--admin-muted)]">{P.monthsIntro}</p>
          <table className="mt-2 tabular-nums">
            <thead>
              <tr className="text-left text-xs text-[var(--admin-muted)]">
                <th className="py-1 pr-8 font-medium">{P.month}</th>
                <th className="py-1 pr-8 text-right font-medium">{P.monthCount}</th>
                <th className="py-1 text-right font-medium">CHF</th>
              </tr>
            </thead>
            <tbody>
              {health.months.map((m) => (
                <tr key={m.month}>
                  <td className="py-1 pr-8">
                    <button type="button" onClick={() => onMonth(m.month)} className="text-[var(--admin-accent)] underline underline-offset-2">
                      {monthName(m.month)}
                    </button>
                  </td>
                  <td className="py-1 pr-8 text-right">{m.count}</td>
                  <td className="py-1 text-right">{formatChf(m.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
