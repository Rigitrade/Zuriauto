"use client";

import { useAdmin } from "@/components/admin/shell/AdminContext";
import { zurichTime } from "@/components/admin/format";
import type { PaymentRow } from "@/lib/payments/queries";
import { formatChf } from "@/lib/rental/money";
import { isHistory, purposeText } from "./paymentText";

/** One payment in a list: what came in, and what it paid or why it waits. */
export function PaymentListItem({ row, onOpen }: { row: PaymentRow; onOpen: () => void }) {
  const P = useAdmin().L.payments;
  const text = P as Record<string, string>;
  return (
    <li className="hover:bg-[var(--admin-sunk)]">
      <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-left">
        <span className="min-w-0">
          <span className="font-medium">CHF {formatChf(row.amountCents)}</span>
          {row.method !== "TWINT" && (
            <span className="ml-1.5 rounded bg-[var(--admin-sunk)] px-1.5 py-0.5 text-[0.6875rem] font-medium text-[var(--admin-muted)]">
              {text[`method${row.method}`] ?? row.method}
            </span>
          )}
          <span className="text-[var(--admin-muted)]"> · {zurichTime(row.paidAt)} · {row.payerName ?? "—"}</span>
          <span className="block truncate text-xs text-[var(--admin-faint)]">{row.message ?? "—"}</span>
        </span>
        <span className="text-sm">
          {row.status === "NEEDS_REVIEW" ? (
            <span className="text-[var(--admin-crit)]">
              {row.reviewReason ? (text[`reason${row.reviewReason}`] ?? row.reviewReason) : ""}
            </span>
          ) : (
            <span className="text-[var(--admin-muted)]">
              {isHistory(row)
                ? P.historyStatus
                : [row.renterName, row.plate, purposeText(row, P)].filter(Boolean).join(" · ") ||
                  (text[`status${row.status}`] ?? row.status)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
