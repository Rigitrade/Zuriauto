"use client";

import { useState } from "react";
import { day, until } from "@/components/admin/format";
import { toZurichInput } from "@/lib/admin/rentalPeriod";
import { ReturnReview } from "./ReturnReview";
import { DocumentsDialog } from "./DocumentsDialog";
import { RentalAccountDialog } from "./RentalAccountDialog";
import { FileText, Wallet } from "lucide-react";
import type { Labels, Rental } from "@/components/admin/types";

/**
 * One open rental.
 *
 * A stacked block rather than a table row, on every width. A rental carries a
 * customer, a car, two dates, a contract number and sometimes a return — six
 * things, which is more than a table row survives on a phone, and the office
 * reads this list at the kerbside as often as at the desk.
 *
 * The returned badge is the loudest thing in the row on purpose: that rental's
 * car is still marked rented and stays that way until somebody here confirms.
 */
export function RentalRow({
  rental,
  L,
  busy,
  onClose,
}: {
  rental: Rental;
  L: Labels;
  busy: boolean;
  /** `endedAt` is the Zurich time the car came back; absent means now. */
  onClose: (endedAt?: string) => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [showingDocuments, setShowingDocuments] = useState(false);
  const [showingAccount, setShowingAccount] = useState(false);
  const returned = Boolean(rental.returnSubmittedAt);

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-t border-[var(--admin-rule)] px-4 py-3.5 first:border-t-0">
      <ReturnReview
        rental={rental}
        L={L}
        busy={busy}
        open={reviewing}
        onClose={() => setReviewing(false)}
        onApprove={() => onClose()}
      />
      <DocumentsDialog
        rental={rental}
        L={L}
        open={showingDocuments}
        onClose={() => setShowingDocuments(false)}
      />
      <RentalAccountDialog
        rental={rental}
        L={L}
        open={showingAccount}
        onClose={() => setShowingAccount(false)}
      />

      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{rental.customerName}</span>
          {returned && (
            <span className="rounded-full bg-[var(--admin-attn-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--admin-attn)] ring-1 ring-inset ring-[var(--admin-attn)]/20">
              {L.rentals.returned}
            </span>
          )}
        </p>

        <p className="mt-1 text-sm text-[var(--admin-muted)]">
          {rental.carModel}
          <span className="mx-1.5 text-[var(--admin-rule-strong)]">·</span>
          <span className="font-mono text-xs tabular-nums">{rental.carPlate}</span>
        </p>

        <p className="mt-1 text-xs text-[var(--admin-faint)] tabular-nums">
          {day(rental.startAt)} – {until(rental.endAt, L.rentals.running)}
          {rental.contractNumber ? ` · ${rental.contractNumber}` : ""}
          {rental.returnSubmittedAt
            ? ` · ${L.rentals.returnedOn} ${day(rental.returnSubmittedAt)}${
                rental.returnContractNumber
                  ? ` · ${rental.returnContractNumber}`
                  : ""
              }`
            : ""}
        </p>
      </div>

      {/* Confirmed, because it moves two rows and is an override rather than
          the return protocol. */}
      <span className="flex shrink-0 flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setShowingDocuments(true)}
        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm text-[var(--admin-muted)] transition-colors hover:bg-[var(--admin-sunk)] hover:text-[var(--admin-ink)]"
      >
        <FileText className="h-4 w-4" aria-hidden="true" />
        {L.docs.heading}
      </button>
      <button
        type="button"
        onClick={() => setShowingAccount(true)}
        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm text-[var(--admin-muted)] transition-colors hover:bg-[var(--admin-sunk)] hover:text-[var(--admin-ink)]"
      >
        <Wallet className="h-4 w-4" aria-hidden="true" />
        {L.account.button}
      </button>

      {returned ? (
        /* A submitted return is never closed blind. The review modal is the
           only path to the button for these, because this is exactly the case
           where the answers that decide money exist and were unreadable. */
        <button
          type="button"
          onClick={() => setReviewing(true)}
          className="h-9 shrink-0 rounded-md bg-[var(--admin-accent)] px-3 text-sm font-medium text-[var(--admin-accent-ink)] transition-opacity hover:opacity-90"
        >
          {L.ret.heading}
        </button>
      ) : confirming ? null : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className={`h-9 shrink-0 rounded-md px-3 text-sm font-medium transition-colors ${
            returned
              ? "bg-[var(--admin-accent)] text-[var(--admin-accent-ink)] hover:opacity-90"
              : "border border-[var(--admin-rule-strong)] text-[var(--admin-muted)] hover:bg-[var(--admin-sunk)] hover:text-[var(--admin-ink)]"
          }`}
        >
          {L.rentals.close}
        </button>
      )}
      </span>

      {confirming && !returned && (
        <CloseForm
          rental={rental}
          L={L}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onClose={onClose}
        />
      )}
    </li>
  );
}

/**
 * The close, with the time the car came back.
 *
 * Filled with now, so a close at the kerbside is the two clicks it always was.
 * A car that came back yesterday and is closed today gets yesterday's time
 * typed in (owner, 14.12.2026), and the rental ends then: the weeks owed are
 * counted to that moment, not to the click.
 *
 * On its own line under the row, as the period correction in the history is:
 * a date box does not fit beside three buttons on a phone.
 */
function CloseForm({
  rental,
  L,
  busy,
  onCancel,
  onClose,
}: {
  rental: Rental;
  L: Labels;
  busy: boolean;
  onCancel: () => void;
  onClose: (endedAt?: string) => Promise<boolean>;
}) {
  // Zurich wall clock, never the browser's: see toZurichInput.
  const [endedAt, setEndedAt] = useState(() => toZurichInput(new Date().toISOString()));
  const now = toZurichInput(new Date().toISOString());
  const start = toZurichInput(rental.startAt);

  // A string compare is a date compare for this format. The server checks the
  // same, with a few minutes' slack for a clock that runs ahead.
  const problem =
    endedAt === ""
      ? null
      : endedAt > now
        ? L.errors.endInFuture
        : start && endedAt < start
          ? L.errors.endBeforeStart
          : null;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (problem || endedAt === "") return;
        void onClose(endedAt);
      }}
      className="grid w-full gap-2.5 rounded-md border border-[var(--admin-rule)] bg-[var(--admin-sunk)]/40 p-3"
    >
      <label className="grid min-w-0 gap-1 sm:max-w-xs">
        <span className="text-xs text-[var(--admin-muted)]">{L.rentals.closeAt}</span>
        <input
          type="datetime-local"
          value={endedAt}
          min={start || undefined}
          max={now}
          required
          onChange={(event) => setEndedAt(event.target.value)}
          className={`h-10 w-full min-w-0 rounded-md border bg-[var(--admin-surface)] px-3 text-sm tabular-nums outline-none focus-visible:ring-2 ${
            problem
              ? "border-[var(--admin-crit)] focus-visible:ring-[var(--admin-crit)]/20"
              : "border-[var(--admin-rule-strong)] focus-visible:border-[var(--admin-accent)] focus-visible:ring-[var(--admin-accent)]/20"
          }`}
        />
      </label>

      {problem ? (
        <p className="text-xs text-[var(--admin-crit)]">{problem}</p>
      ) : (
        <p className="text-xs text-[var(--admin-faint)]">{L.rentals.closeAtHint}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || problem !== null || endedAt === ""}
          className="h-9 rounded-md bg-[var(--admin-accent)] px-3 text-sm font-medium text-[var(--admin-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {L.rentals.closeConfirm}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-9 rounded-md px-2.5 text-sm text-[var(--admin-muted)] underline underline-offset-2"
        >
          {L.rentals.cancel}
        </button>
      </div>
    </form>
  );
}
