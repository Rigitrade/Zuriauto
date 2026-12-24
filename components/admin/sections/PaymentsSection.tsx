"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Wallet } from "lucide-react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { Panel } from "@/components/admin/parts/Panel";
import { PaymentDetail } from "@/components/admin/parts/PaymentDetail";
import { PaymentListItem } from "@/components/admin/parts/PaymentListItem";
import { PaymentMonth } from "@/components/admin/parts/PaymentMonth";
import { PaymentHealthPanel } from "@/components/admin/parts/PaymentHealthPanel";
import { PaymentReviewBoard } from "@/components/admin/parts/PaymentReviewBoard";
import { PaymentMailsPanel } from "@/components/admin/parts/PaymentMailsPanel";
import { RentalAccountDialog, type AccountSubject } from "@/components/admin/parts/RentalAccountDialog";
import { formatChf } from "@/lib/rental/money";
import { zurichDay, zurichTime } from "@/components/admin/format";
import type { OwedRow } from "@/lib/payments/account";
import type { PaymentMailIssueRow, PaymentRow } from "@/lib/payments/queries";
import type { PaymentHealth } from "@/lib/payments/health";
import type { ReviewGroup } from "@/lib/payments/review";

/**
 * The finance page. "Offene Beträge": who still owes money, each rental's
 * account one click away (record cash, waive a week, reopen one). "E-Mails":
 * what the daily run will write about payments, and every payment email sent,
 * with the wrong ones to answer. Then the TWINT payments: what waits,
 * renter by renter; what is booked; and those from before the system. Opens on "Offene Beträge".
 */

type Tab = "owed" | "mails" | "review" | "booked" | "all" | "history";
const TABS: Tab[] = ["owed", "mails", "review", "booked", "all", "history"];

export function PaymentsSection() {
  const { L, reload, write, busy } = useAdmin();
  const P = L.payments;
  const params = useSearchParams();
  const router = useRouter();
  const tab = (TABS.includes(params.get("tab") as Tab) ? params.get("tab") : "owed") as Tab;
  const paymentId = params.get("payment");
  const month = params.get("month");
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [groups, setGroups] = useState<ReviewGroup[] | null>(null);
  const [health, setHealth] = useState<PaymentHealth | null>(null);
  const [owed, setOwed] = useState<OwedRow[] | null>(null);
  const [issues, setIssues] = useState<PaymentMailIssueRow[]>([]);
  const [accountFor, setAccountFor] = useState<AccountSubject | null>(null);

  const load = useCallback(async () => {
    // The issues come with the payments list; "Offene Beträge" asks for them too.
    const response = await fetch(`/api/admin/payments/?tab=${tab === "owed" || tab === "mails" ? "review" : tab}`);
    if (response.ok) {
      const body = await response.json();
      setRows(body.payments);
      setGroups(body.groups);
      setHealth(body.health ?? null);
      setIssues(body.issues ?? []);
    }
    if (tab === "owed") {
      const owedResponse = await fetch("/api/admin/payments/owed/");
      if (owedResponse.ok) setOwed(((await owedResponse.json()) as { rows: OwedRow[] }).rows);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const go = (next: { tab?: Tab; payment?: string | null; month?: string | null }) => {
    const query = new URLSearchParams({ tab: next.tab ?? tab });
    // A payment opened from a month goes back to that month.
    const inMonth = next.month === undefined ? month : next.month;
    if (inMonth) query.set("month", inMonth);
    if (next.payment) query.set("payment", next.payment);
    router.push(`/admin/payments/?${query.toString()}`);
  };

  if (paymentId) {
    return (
      <PaymentDetail
        paymentId={paymentId}
        onBack={() => go({ payment: null })}
        onChanged={() => {
          void load();
          void reload();
        }}
      />
    );
  }

  if (month) {
    return (
      <PaymentMonth
        key={month}
        month={month}
        months={health?.months ?? []}
        onMonth={(next) => go({ month: next })}
        onOpen={(id) => go({ payment: id })}
        onBack={() => go({ month: null })}
      />
    );
  }

  const tabs: [Tab, string][] = [
    ["owed", P.tabOwed],
    ["mails", P.tabMails],
    ["review", P.tabReview],
    ["booked", P.tabBooked],
    ["all", P.tabAll],
    ["history", P.tabHistory],
  ];

  return (
    <div className="space-y-4">
      {accountFor && (
        <RentalAccountDialog
          rental={accountFor}
          L={L}
          open
          onClose={() => {
            setAccountFor(null);
            void load();
          }}
        />
      )}
      <header>
        <h1 className="text-xl font-semibold tracking-tight">{P.heading}</h1>
        <p className="mt-1 text-sm text-[var(--admin-muted)]">{P.intro}</p>
      </header>

      {health && <PaymentHealthPanel health={health} onChecked={load} onMonth={(next) => go({ month: next })} />}

      {/* Above the payments: a forged notification or a layout TWINT changed
          is the one thing here that can mean money is arriving unseen. */}
      {issues.length > 0 && (
        <Panel title={P.issuesHeading} meta={String(issues.length)}>
          <p className="border-b border-[var(--admin-rule)] px-4 py-3 text-sm text-[var(--admin-muted)]">{P.issuesIntro}</p>
          <ul className="divide-y divide-[var(--admin-rule)]">
            {issues.map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="text-[var(--admin-crit)]">
                    {(P as Record<string, string>)[`issue${issue.reason}`] ?? issue.reason}
                  </span>
                  {issue.detail && <span className="text-[var(--admin-muted)]"> · {issue.detail}</span>}
                  <span className="block truncate text-xs text-[var(--admin-faint)]">
                    {[issue.receivedAt ? zurichTime(issue.receivedAt) : null, issue.subject].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (await write(`/api/admin/payments/issues/${issue.id}/resolve/`, { method: "POST" })) await load();
                  }}
                  className="inline-flex h-8 items-center rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm hover:bg-[var(--admin-sunk)] disabled:opacity-50"
                >
                  {P.issueResolve}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {tab === "mails" && (
        <nav className="flex flex-wrap gap-1" aria-label={P.heading}>
          {tabs.map(([key, name]) => (
            <button
              key={key}
              type="button"
              onClick={() => go({ tab: key })}
              aria-current={key === tab ? "page" : undefined}
              className={`h-8 rounded-md px-3 text-sm ${
                key === tab
                  ? "bg-[var(--admin-accent)] text-[var(--admin-accent-ink)]"
                  : "text-[var(--admin-muted)] hover:bg-[var(--admin-sunk)]"
              }`}
            >
              {name}
            </button>
          ))}
        </nav>
      )}
      {tab === "mails" && <PaymentMailsPanel onOpenAccount={setAccountFor} />}

      {tab !== "mails" && (
      <Panel
        title={tab === "owed" ? P.tabOwed : P.heading}
        meta={tab === "owed" ? (owed ? String(owed.length) : undefined) : rows ? String(rows.length) : undefined}
        action={
          <nav className="flex flex-wrap gap-1" aria-label={P.heading}>
            {tabs.map(([key, name]) => (
              <button
                key={key}
                type="button"
                onClick={() => go({ tab: key })}
                aria-current={key === tab ? "page" : undefined}
                className={`h-8 rounded-md px-3 text-sm ${
                  key === tab
                    ? "bg-[var(--admin-accent)] text-[var(--admin-accent-ink)]"
                    : "text-[var(--admin-muted)] hover:bg-[var(--admin-sunk)]"
                }`}
              >
                {name}
              </button>
            ))}
          </nav>
        }
      >
        {tab === "owed" ? (
          <>
            <p className="border-b border-[var(--admin-rule)] px-4 py-3 text-sm text-[var(--admin-muted)]">{P.owedIntro}</p>
            {owed && owed.length === 0 && <p className="px-4 py-6 text-sm text-[var(--admin-muted)]">{P.owedNone}</p>}
            <ul className="divide-y divide-[var(--admin-rule)]">
              {(owed ?? []).map((row) => (
                <li key={row.rentalId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{row.renterName}</span>
                      <span className="font-mono text-xs tabular-nums text-[var(--admin-muted)]">{row.plate}</span>
                      {row.closed && (
                        <span className="rounded-full bg-[var(--admin-attn-soft)] px-2 py-0.5 text-xs font-medium text-[var(--admin-attn)]">
                          {P.owedReturned}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums">
                      {[
                        row.owedCents > 0 && row.oldestDue ? (
                          <span key="owed" className="text-[var(--admin-crit)]">
                            {P.owedOpenSince.replace("{x}", formatChf(row.owedCents)).replace("{d}", zurichDay(row.oldestDue))}
                          </span>
                        ) : null,
                        row.depositMissingCents > 0 ? (
                          <span key="deposit" className="text-[var(--admin-attn)]">
                            {P.owedDepositMissing.replace("{x}", formatChf(row.depositMissingCents))}
                          </span>
                        ) : null,
                        row.pendingWeeks > 0 ? (
                          <span key="pending" className="text-[var(--admin-attn)]">
                            {P.owedWeeksToDecide.replace("{n}", String(row.pendingWeeks))}
                          </span>
                        ) : null,
                      ]
                        .filter(Boolean)
                        .flatMap((part, i) => (i === 0 ? [part] : [<span key={`sep${i}`} className="text-[var(--admin-faint)]"> · </span>, part]))}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAccountFor({ id: row.rentalId, customerName: row.renterName })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm text-[var(--admin-muted)] transition-colors hover:bg-[var(--admin-sunk)] hover:text-[var(--admin-ink)]"
                  >
                    <Wallet className="h-4 w-4" aria-hidden="true" />
                    {L.account.button}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : tab === "review" ? (
          groups && <PaymentReviewBoard groups={groups} onOpen={(id) => go({ payment: id })} onOpenAccount={setAccountFor} onChanged={load} />
        ) : (
          <>
            {tab === "history" && (
              <p className="border-b border-[var(--admin-rule)] px-4 py-3 text-sm text-[var(--admin-muted)]">{P.historyIntro}</p>
            )}
            {rows && rows.length === 0 && <p className="px-4 py-6 text-sm text-[var(--admin-muted)]">{P.empty}</p>}
            <ul className="divide-y divide-[var(--admin-rule)]">
              {(rows ?? []).map((row) => (
                <PaymentListItem key={row.id} row={row} onOpen={() => go({ payment: row.id })} />
              ))}
            </ul>
          </>
        )}
      </Panel>
      )}
    </div>
  );
}
