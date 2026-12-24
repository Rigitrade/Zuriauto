"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { zurichTime } from "@/components/admin/format";
import type { PaymentHealth } from "@/lib/payments/health";
import type { PaymentRow } from "@/lib/payments/queries";
import { formatChf } from "@/lib/rental/money";
import { isHistory, monthName, purposeText } from "./paymentText";

type Part = "booked" | "review" | "history" | "ignored";

const partOf = (row: PaymentRow): Part =>
  row.status === "BOOKED" ? "booked" : row.status === "NEEDS_REVIEW" ? "review" : isHistory(row) ? "history" : "ignored";

const PART_COLOUR: Record<Part, string> = {
  booked: "bg-[var(--admin-good)]",
  review: "bg-[var(--admin-attn)]",
  history: "bg-[var(--admin-rule-strong)]",
  ignored: "bg-[var(--admin-faint)]",
};

/** The header and every line share these columns, so the amounts stand under
 *  each other the way TWINT's portal lists them. */
const COLUMNS = "sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1.2fr)_6.5rem] sm:gap-x-4";

const sum = (rows: PaymentRow[]) => rows.reduce((total, r) => total + r.amountCents, 0);

/** One month of the monthly check: every TWINT payment in it, line by line, to
 *  tick off against TWINT's portal. Mount it with the month as its key. */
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
  const { L, language } = useAdmin();
  const P = L.payments;
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [only, setOnly] = useState<Part | null>(null);

  useEffect(() => {
    let current = true;
    fetch(`/api/admin/payments/?month=${month}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const { payments } = (await response.json()) as { payments: PaymentRow[] };
        if (current) setRows(payments);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [month]);

  const names: Record<Part, string> = {
    booked: P.tabBooked,
    review: P.tabReview,
    history: P.monthEarlier,
    ignored: P.statusIGNORED,
  };
  const all = rows ?? [];
  const parts = (Object.keys(names) as Part[])
    .map((part) => ({ part, rows: all.filter((r) => partOf(r) === part) }))
    .filter((p) => p.rows.length > 0);
  const total = sum(all);
  const shown = only ? all.filter((r) => partOf(r) === only) : all;

  // Newest first, as the months arrive.
  const at = months.findIndex((m) => m.month === month);
  const newer = at > 0 ? months[at - 1].month : null;
  const older = at >= 0 && at < months.length - 1 ? months[at + 1].month : null;
  const step =
    "grid h-9 w-9 place-items-center rounded-md border border-[var(--admin-rule-strong)] bg-[var(--admin-surface)] text-[var(--admin-muted)] hover:bg-[var(--admin-sunk)] hover:text-[var(--admin-ink)] disabled:opacity-40 disabled:hover:bg-[var(--admin-surface)]";

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="text-sm text-[var(--admin-muted)] hover:underline">
        ← {P.monthsBack}
      </button>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{monthName(month, language)}</h1>
        <nav className="flex items-center gap-2" aria-label={P.monthsHeading}>
          <button type="button" className={step} disabled={!older} onClick={() => older && onMonth(older)} aria-label={P.monthOlder}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <select
            value={month}
            onChange={(event) => onMonth(event.target.value)}
            aria-label={P.month}
            className="h-9 rounded-md border border-[var(--admin-rule-strong)] bg-[var(--admin-surface)] px-2 text-sm"
          >
            {at < 0 && <option value={month}>{monthName(month, language)}</option>}
            {months.map((m) => (
              <option key={m.month} value={m.month}>
                {monthName(m.month, language)}
              </option>
            ))}
          </select>
          <button type="button" className={step} disabled={!newer} onClick={() => newer && onMonth(newer)} aria-label={P.monthNewer}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      </header>

      {failed && (
        <p role="alert" className="rounded-xl bg-[var(--admin-crit-soft)] px-4 py-3 text-sm text-[var(--admin-crit)]">
          {P.monthFailed}
        </p>
      )}

      {rows && (
        <section className="overflow-hidden rounded-xl border border-[var(--admin-rule)] bg-[var(--admin-surface)]">
          <div className="px-4 pb-3 pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="text-2xl font-semibold tabular-nums tracking-tight">CHF {formatChf(total)}</p>
              <p className="text-sm text-[var(--admin-muted)]">{paymentCount(all.length, P)}</p>
            </div>
            {total > 0 && (
              <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                {parts.map((p) => (
                  <div
                    key={p.part}
                    className={`${PART_COLOUR[p.part]} ${only && only !== p.part ? "opacity-25" : ""}`}
                    style={{ width: `${(sum(p.rows) / total) * 100}%` }}
                  />
                ))}
              </div>
            )}
            <div className="-mx-2 mt-2 flex flex-wrap gap-x-2" role="group" aria-label={P.monthShow}>
              {parts.map((p) => (
                <button
                  key={p.part}
                  type="button"
                  aria-pressed={only === p.part}
                  onClick={() => setOnly(only === p.part ? null : p.part)}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                    only === p.part ? "bg-[var(--admin-sunk)]" : "hover:bg-[var(--admin-sunk)]"
                  }`}
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${PART_COLOUR[p.part]}`} aria-hidden="true" />
                  <span>
                    {names[p.part]} <span className="text-[var(--admin-muted)]">({p.rows.length})</span>
                  </span>
                  <span className="tabular-nums text-[var(--admin-muted)]">CHF {formatChf(sum(p.rows))}</span>
                </button>
              ))}
              {only && (
                <button type="button" onClick={() => setOnly(null)} className="px-2 py-1.5 text-sm text-[var(--admin-accent)] hover:underline">
                  {P.monthShowAll}
                </button>
              )}
            </div>
          </div>

          <div
            aria-hidden="true"
            className={`hidden border-t border-[var(--admin-rule)] bg-[var(--admin-sunk)] px-4 py-2 text-xs font-medium text-[var(--admin-muted)] sm:grid ${COLUMNS}`}
          >
            <span>{P.paidAt}</span>
            <span>{P.payer}</span>
            <span>{P.monthPaidFor}</span>
            <span className="text-right">CHF</span>
          </div>
          {shown.length === 0 && <p className="border-t border-[var(--admin-rule)] px-4 py-6 text-sm text-[var(--admin-muted)]">{P.empty}</p>}
          <ul className="divide-y divide-[var(--admin-rule)] border-t border-[var(--admin-rule)]">
            {shown.map((row) => (
              <MonthLine key={row.id} row={row} onOpen={() => onOpen(row.id)} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A line of the table on a wide screen; on a phone payer and amount first. */
function MonthLine({ row, onOpen }: { row: PaymentRow; onOpen: () => void }) {
  const P = useAdmin().L.payments;
  const text = P as Record<string, string>;
  const part = partOf(row);
  const [day, time] = zurichTime(row.paidAt).split(", ");
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-2.5 text-left text-sm hover:bg-[var(--admin-sunk)] sm:items-baseline ${COLUMNS}`}
      >
        <span className="order-3 col-span-2 tabular-nums text-[var(--admin-muted)] sm:order-1 sm:col-span-1">
          <span className="sm:text-[var(--admin-ink)]">{day}</span> {time}
        </span>
        <span className="order-1 min-w-0 sm:order-2">
          <span className="block truncate font-medium">{row.payerName ?? "—"}</span>
          {row.message && <span className="block truncate text-xs text-[var(--admin-muted)]">{row.message}</span>}
        </span>
        <span className="order-4 col-span-2 min-w-0 sm:order-3 sm:col-span-1">
          {part === "booked" ? (
            <>
              <span className="block truncate">{purposeText(row, P) ?? P.statusBOOKED}</span>
              <span className="block truncate text-xs text-[var(--admin-muted)]">
                {[row.renterName, row.plate].filter(Boolean).join(", ")}
              </span>
            </>
          ) : part === "review" ? (
            <>
              <span className="block font-medium text-[var(--admin-attn)]">{P.tabReview}</span>
              {row.reviewReason && (
                <span className="block text-xs text-[var(--admin-muted)]">{text[`reason${row.reviewReason}`] ?? row.reviewReason}</span>
              )}
            </>
          ) : (
            <span className="text-[var(--admin-muted)]">{part === "history" ? P.historyStatus : P.statusIGNORED}</span>
          )}
        </span>
        <span className="order-2 text-right font-semibold tabular-nums sm:order-4">{formatChf(row.amountCents)}</span>
      </button>
    </li>
  );
}

export const paymentCount = (count: number, P: { monthOne: string; monthMany: string }) =>
  (count === 1 ? P.monthOne : P.monthMany).replace("{n}", String(count));
