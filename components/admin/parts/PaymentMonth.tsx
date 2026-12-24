"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { Panel } from "@/components/admin/parts/Panel";
import type { PaymentHealth } from "@/lib/payments/health";
import type { PaymentRow } from "@/lib/payments/queries";
import { formatChf } from "@/lib/rental/money";
import { PaymentListItem } from "./PaymentListItem";
import { isHistory, monthName } from "./paymentText";

/** One month of the monthly check: every TWINT payment in it, line by line, to
 *  tick off against TWINT's portal. */
export function PaymentMonth({
  month,
  months,
  onMonth,
  onOpen,
  onBack,
}: {
  month: string;
  months: PaymentHealth["months"];
  onMonth: (month: string) => void;
  onOpen: (paymentId: string) => void;
  onBack: () => void;
}) {
  const P = useAdmin().L.payments;
  const [loaded, setLoaded] = useState<{ month: string; rows: PaymentRow[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setFailed(false);
    fetch(`/api/admin/payments/?month=${month}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const { payments } = (await response.json()) as { payments: PaymentRow[] };
        if (current) setLoaded({ month, rows: payments });
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [month]);

  // Never last month's payments under this month's name.
  const rows = loaded?.month === month ? loaded.rows : null;
  const parts: [string, PaymentRow[]][] = [
    [P.tabBooked, (rows ?? []).filter((r) => r.status === "BOOKED")],
    [P.tabReview, (rows ?? []).filter((r) => r.status === "NEEDS_REVIEW")],
    [P.tabHistory, (rows ?? []).filter(isHistory)],
    [P.statusIGNORED, (rows ?? []).filter((r) => r.status === "IGNORED" && !isHistory(r))],
  ];
  const total = (list: PaymentRow[]) => formatChf(list.reduce((sum, r) => sum + r.amountCents, 0));

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="text-sm text-[var(--admin-muted)] hover:text-[var(--admin-ink)]">
        ← {P.monthsBack}
      </button>
      <nav className="flex flex-wrap gap-1" aria-label={P.monthsHeading}>
        {months.map((m) => (
          <button
            key={m.month}
            type="button"
            onClick={() => onMonth(m.month)}
            aria-current={m.month === month ? "page" : undefined}
            className={`h-8 rounded-md px-3 text-sm tabular-nums ${
              m.month === month
                ? "bg-[var(--admin-accent)] text-[var(--admin-accent-ink)]"
                : "text-[var(--admin-muted)] hover:bg-[var(--admin-sunk)]"
            }`}
          >
            {monthName(m.month)}
          </button>
        ))}
      </nav>
      <Panel title={`TWINT ${monthName(month)}`} meta={rows ? String(rows.length) : undefined}>
        {failed && (
          <p role="alert" className="px-4 py-6 text-sm text-[var(--admin-crit)]">
            {P.monthFailed}
          </p>
        )}
        {rows && (
          <>
            <div className="border-b border-[var(--admin-rule)] px-4 py-3 text-sm tabular-nums">
              <p className="font-semibold">{P.monthTotal.replace("{x}", total(rows))}</p>
              <p className="mt-0.5 text-[var(--admin-muted)]">
                {parts
                  .filter(([, list]) => list.length > 0)
                  .map(([name, list]) => `${name}: ${list.length} (CHF ${total(list)})`)
                  .join(" · ")}
              </p>
            </div>
            {rows.length === 0 && <p className="px-4 py-6 text-sm text-[var(--admin-muted)]">{P.empty}</p>}
            <ul className="divide-y divide-[var(--admin-rule)]">
              {rows.map((row) => (
                <PaymentListItem key={row.id} row={row} onOpen={() => onOpen(row.id)} />
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}
