"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { Panel } from "@/components/admin/parts/Panel";
import { RentalAccountDialog, type AccountSubject } from "@/components/admin/parts/RentalAccountDialog";
import { guessText, isHistory, purposeText, weekSpan } from "./paymentText";
import { zurichTime } from "@/components/admin/format";
import { formatChf } from "@/lib/rental/money";
import type { PaymentDetailData } from "@/lib/payments/queries";
import { bookOptions, fitting } from "./bookOptions";


/** One payment: what TWINT said, why it waits, and the choice to book it. */
export function PaymentDetail({
  paymentId,
  onBack,
  onChanged,
}: {
  paymentId: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const { L, write, busy } = useAdmin();
  const P = L.payments;
  const [detail, setDetail] = useState<PaymentDetailData | null>(null);
  const [rentalId, setRentalId] = useState<string>("");
  const [optionKey, setOptionKey] = useState<string>("credit");
  /** Further weeks the same payment paid, besides the one chosen. */
  const [extra, setExtra] = useState<string[]>([]);
  /** "Zahler merken": on by default when TWINT passed on an email or phone. */
  const [remember, setRemember] = useState(false);
  const [note, setNote] = useState("");
  /** The rental whose Mietkonto is open: the booked one, or the one chosen to book to. */
  const [accountFor, setAccountFor] = useState<AccountSubject | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/payments/${paymentId}/`);
    if (!response.ok) return;
    const data: PaymentDetailData = await response.json();
    setDetail(data);
    const guessed = data.choices.find((c) => c.rentalId === data.guess?.rentalId);
    // Only a rental the payment points to. Any other would look like a
    // suggestion and get a stranger's money booked: the office chooses.
    const first = guessed ?? data.choices.find((c) => c.isCandidate);
    setRentalId(first?.rentalId ?? "");
    setOptionKey(
      guessed && data.guess ? `week:${data.guess.chargeId}` : fitting(bookOptions(first, L.payments), data.amountCents)
    );
    setExtra(guessed && data.guess ? data.guess.extraChargeIds : []);
    setRemember(Boolean(data.payerEmail || data.payerPhone));
  }, [paymentId, L.payments]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!detail) return null;
  const choice = detail.choices.find((c) => c.rentalId === rentalId);
  const options = bookOptions(choice, P);
  // Empty when the amount fits more than one option: the office chooses.
  const option = optionKey ? options.find((o) => o.key === optionKey) : undefined;
  const more = option?.chargeId ? (choice?.openCharges ?? []).filter((c) => c.id !== option.chargeId) : [];
  const extraWeeks = more.filter((c) => extra.includes(c.id));
  const expected =
    option && option.expectedCents !== null
      ? extraWeeks.reduce((sum, c) => sum + c.amountCents, option.expectedCents)
      : null;
  const amountWarning =
    expected !== null && expected !== detail.amountCents
      ? P.amountWarn.replace("{a}", formatChf(detail.amountCents)).replace("{b}", formatChf(expected))
      : null;
  // One week may be booked with a warning; several must be paid in full.
  const tooMuch = extraWeeks.length > 0 && expected !== null && expected > detail.amountCents;
  const act = async (body: unknown) => {
    if (await write(`/api/admin/payments/${paymentId}/actions/`, { method: "POST", body: JSON.stringify(body) })) {
      await load();
      onChanged();
    }
  };
  const reason = detail.reviewReason ? ((P as Record<string, string>)[`reason${detail.reviewReason}`] ?? detail.reviewReason) : null;
  const field = "h-9 w-full rounded-md border border-[var(--admin-rule-strong)] bg-[var(--admin-surface)] px-2 text-sm";
  const button = "inline-flex h-9 items-center rounded-md px-4 text-sm disabled:opacity-50";

  const accountLink = "ml-2 text-xs text-[var(--admin-muted)] underline underline-offset-2 hover:text-[var(--admin-ink)]";

  return (
    <div className="space-y-4">
      {accountFor && <RentalAccountDialog rental={accountFor} L={L} open onClose={() => setAccountFor(null)} />}
      <button type="button" onClick={onBack} className="text-sm text-[var(--admin-muted)] hover:underline">
        ← {P.back}
      </button>

      <Panel
        title={`CHF ${formatChf(detail.amountCents)} · ${zurichTime(detail.paidAt)}`}
        meta={isHistory(detail) ? P.historyStatus : ((P as Record<string, string>)[`status${detail.status}`] ?? detail.status)}
      >
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 px-4 py-3 text-sm">
          <dt className="text-[var(--admin-muted)]">{P.payer}</dt>
          <dd>{[detail.payerName, detail.payerEmail, detail.payerPhone].filter(Boolean).join(" · ") || "—"}</dd>
          <dt className="text-[var(--admin-muted)]">{P.message}</dt>
          <dd className="whitespace-pre-line">{detail.message ?? "—"}</dd>
          {reason && (
            <>
              <dt className="text-[var(--admin-muted)]">{P.why}</dt>
              <dd>
                <span className="text-[var(--admin-crit)]">{reason}</span>
                {detail.guess && <span className="block">{guessText(detail.guess, P)}</span>}
              </dd>
            </>
          )}
          {detail.renterName && (
            <>
              <dt className="text-[var(--admin-muted)]">{P.renter}</dt>
              <dd>
                {[detail.renterName, detail.plate, purposeText(detail, P)]
                  .filter(Boolean)
                  .join(" · ")}
                {detail.rentalId && (
                  <button
                    type="button"
                    onClick={() => setAccountFor({ id: detail.rentalId!, customerName: detail.renterName! })}
                    className={accountLink}
                  >
                    {L.account.button}
                  </button>
                )}
              </dd>
            </>
          )}
        </dl>
      </Panel>

      {detail.status === "NEEDS_REVIEW" && (
        <Panel title={P.book}>
          <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
            <label className="text-sm">
              {P.chooseRental}
              <select
                className={field}
                value={rentalId}
                onChange={(e) => {
                  setRentalId(e.target.value);
                  setExtra([]);
                  const next = detail.choices.find((c) => c.rentalId === e.target.value);
                  setOptionKey(fitting(bookOptions(next, P), detail.amountCents));
                }}
              >
                {!choice && (
                  <option value="" disabled>
                    {P.chooseRenter}
                  </option>
                )}
                {detail.choices.map((c) => (
                  <option key={c.rentalId} value={c.rentalId}>
                    {c.isCandidate ? "★ " : ""}
                    {c.renterName} · {c.plate} · {c.carModel}
                  </option>
                ))}
              </select>
              {choice && (
                <button
                  type="button"
                  onClick={() => setAccountFor({ id: choice.rentalId, customerName: choice.renterName })}
                  className={`${accountLink} ml-0 mt-1`}
                >
                  {L.account.button}
                </button>
              )}
            </label>
            <label className="text-sm">
              {P.purpose}
              <select className={field} disabled={!choice} value={option?.key ?? ""} onChange={(e) => setOptionKey(e.target.value)}>
                {!option && (
                  <option value="" disabled>
                    {P.choosePurpose}
                  </option>
                )}
                {options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {more.length > 0 && (
              <fieldset className="text-sm sm:col-span-2">
                <legend className="mb-1">{P.moreWeeks}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {more.map((c) => (
                    <label key={c.id} className="inline-flex items-center gap-2 tabular-nums">
                      <input
                        type="checkbox"
                        checked={extra.includes(c.id)}
                        onChange={(e) => setExtra(e.target.checked ? [...extra, c.id] : extra.filter((id) => id !== c.id))}
                      />
                      {c.weekNumber === 0
                        ? P.purposeReturnBalance
                        : `${P.purposeWeek.replace("{n}", String(c.weekNumber))} · ${weekSpan(c.dueDate)}`}{" "}
                      · CHF {formatChf(c.amountCents)}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {amountWarning && <p className="text-xs text-[var(--admin-attn)] sm:col-span-2">{amountWarning}</p>}
            {(detail.payerEmail || detail.payerPhone) && (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="mt-0.5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                <span>{P.rememberPayer}</span>
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-[var(--admin-rule)] px-4 py-3">
            <button
              type="button"
              disabled={busy || !rentalId || !option || tooMuch}
              onClick={() =>
                act({
                  action: "book",
                  rentalId,
                  chargeId: option?.chargeId ?? null,
                  extraChargeIds: extraWeeks.map((c) => c.id),
                  depositCents: option?.depositCents ?? 0,
                  rememberPayer: remember,
                })
              }
              className={`${button} bg-[var(--admin-accent)] text-[var(--admin-accent-ink)]`}
            >
              {P.book}
            </button>
            <input
              className={`${field} max-w-xs`}
              placeholder={P.ignoreNote}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="button"
              disabled={busy || !note.trim()}
              onClick={() => act({ action: "ignore", note })}
              className={`${button} border border-[var(--admin-rule-strong)]`}
            >
              {P.ignore}
            </button>
          </div>
        </Panel>
      )}

      {detail.status !== "NEEDS_REVIEW" && !isHistory(detail) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => act({ action: "undo" })}
          className={`${button} border border-[var(--admin-rule-strong)]`}
        >
          {P.undo}
        </button>
      )}

      <Panel title={P.timeline}>
        <ul className="space-y-1 px-4 py-3 text-sm">
          {detail.events.map((e) => (
            <li key={`${e.type}-${e.createdAt}`}>
              {zurichTime(e.createdAt)} · {e.type} · {e.actorName ?? P.bySystem}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
