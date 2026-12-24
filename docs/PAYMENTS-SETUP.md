# TWINT payments — switching it on

The site reads TWINT's payment emails (from `no-reply@twintpay.ch`), books
each payment to the right weekly charge when two signals agree, and lists
the rest under **Zahlungen** in `/admin`. Design:
`docs/superpowers/specs/2026-10-12-twint-payments-design.md`.

Nothing here runs until `TWINT_IMAP_USER` is set. Without it the cron route
answers `{"ok":true,"skipped":"not-configured"}` and does nothing else.

## 1. A mailbox only for TWINT

1. Hostinger hPanel → **Emails** → create `payments@zuriauto.ch`.
2. In the webmail of `info@zuriauto.ch` add a filter: **From contains**
   `no-reply@twintpay.ch` → **forward a copy** to `payments@zuriauto.ch`
   (keep the original in info@).

   Why: the site then holds the password of a mailbox that only ever
   contains TWINT's emails — never the password to customer mail.
3. Check that the forwarded copy still carries TWINT's signature. Put the
   `payments@` login in `.env.local` and run:

   ```
   TWINT_IMAP_USER=payments@zuriauto.ch
   TWINT_IMAP_PASS=<that mailbox's password>
   ```

   ```bash
   pnpm twint:peek
   ```

   Every email must show `DKIM pass`. If the forwarded copies do not, read
   `info@` directly instead (set `TWINT_IMAP_USER=info@zuriauto.ch`) and
   write that decision here.
4. See what the site would do with those emails, against the real data,
   before anything is switched on:

   ```bash
   pnpm twint:dry-run              # -- --days 60 looks further back
   ```

   It runs the cron's own steps inside a read-only database transaction:
   nothing is stored, booked or sent. Each email ends in "would BOOK" (and
   to which rental) or "would WAIT" (and why). Without a mailbox login,
   saved originals work too: `pnpm twint:dry-run -- --eml <folder>`.

## 2. The variables in Vercel

Vercel → project **zuriauto-6v88** → Settings → Environment Variables,
Production:

| Variable | Value |
| --- | --- |
| `TWINT_IMAP_USER` | `payments@zuriauto.ch` (or `info@…`, see above) |
| `TWINT_IMAP_PASS` | that mailbox's password |
| `TWINT_IMAP_HOST` | only if not `imap.hostinger.com` |
| `TWINT_IMAP_PORT` | only if not `993` |
| `TWINT_IMAP_MAILBOX` | only if not `INBOX` |
| `TWINT_LOOKBACK_DAYS` | only if not `14` |
| `TWINT_STORE_NAME` | only if the "Name des Stores" line in TWINT's email is not `Zuriauto` — a notification for any other store books nothing |

`CRON_SECRET` already exists; the payments route uses the same one.
Redeploy after changing variables — they are read at build time.

## 3. The trigger

Live since 22.12.2026: `vercel.json` runs it twice a day, at 05:00 UTC, before
the daily run at 06:00 sends reminders, and at 16:00 UTC. The mailbox is `pay@zuriauto.ch`,
which TWINT writes to directly. On the free plan a cron may start up to 59
minutes late, so keep the two at least an hour apart.

For every 10 minutes instead:

Vercel's free plan runs crons once a day, so use an external scheduler:

- **cron-job.org** (free): new job, URL
  `https://www.zuriauto.ch/api/cron/payments/`, every 10 minutes, method
  **POST**, header `Authorization: Bearer <CRON_SECRET>`.
- Or, on Vercel Pro, add to `crons` in `vercel.json`:
  `{ "path": "/api/cron/payments/", "schedule": "*/10 * * * *" }`.

Switch on the scheduler's failure email (cron-job.org: job → Notifications
→ "execution failed"). A run that cannot read the mailbox — a changed
password, Hostinger down — answers 500, and nothing else will tell anyone.

## 4. The first run

Call it once by hand and read the counts:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://www.zuriauto.ch/api/cron/payments/
```

The first run reads everything from the last 14 days. Payments older than
the feature mostly land in `review` — their weeks may already be marked
paid by hand. `unsigned` or `unreadable` above 0 means: look at that email
with `pnpm twint:peek` before going further.

Running it twice is harmless: the second run counts every email as
`duplicate`.

## 4a. What books itself, and what the office confirms

Since November 2026 TWINT passes on a typed name and the message, no email or
phone. A payment books itself when the plate, the family name of the renter
who has the car, and the exact amount of a due week agree. When somebody else
paid, the site guesses the week (`lib/payments/guess.ts`), shows it under
**Zahlungen → Zu prüfen** with **Bestätigen**, and emails the office once per
payment. Each run first asks again about payments that waited for an unknown
payer; one the office has undone is left alone.

**Zu prüfen** groups the waiting payments by renter. The office ticks the weeks
a payment paid — one or several (`Payment.chargeId` and `extraChargeIds`) —
and confirms. **Früher** holds the TWINT payments from before 05.11.2026: status
IGNORED with reason BEFORE_CUTOVER, booked to nothing.

## 4b. Emails nothing was booked from

An email that claims to be from TWINT but is not signed by it, one whose
fields cannot be read, or one for another store books nothing. Each is listed
once under **Zahlungen → TWINT-Mails ohne Buchung** and counted on the
Overview until somebody marks it **Erledigt**. Several "Nicht lesbar" at once
usually means TWINT changed its email: send one to the developer.

## 4c. Is every payment read?

The job reads every folder of the mailbox except Sent and Drafts, spam and
trash included. Each run is stored in `PaymentRun` (`lib/payments/run.ts`).
The Overview and **Zahlungen** warn (`lib/payments/health.ts`) when the mailbox
could not be read, no run was made for 18 hours, an email broke while it was
stored, or the site cannot log in to send email. When only the mailbox fails,
the office also gets one email a day about it.

**Jetzt prüfen** on the payments page runs the job at once. **TWINT pro Monat**
there gives the number and total of TWINT payments per month, and each payment behind them: compare it with
the TWINT portal once a month. It is the only check that also catches a
payment TWINT never sent an email about.

After changing the mailbox password, update `TWINT_IMAP_PASS` (and
`SMTP_PASS` for the sending account), redeploy, and click **Jetzt prüfen**.

## 5. The first week

Open **Zahlungen** daily. Note how many payments booked themselves and why
the others waited. If most wait because customers do not write the plate
and week, two things help, in this order:

1. In the TWINT merchant portal, make the **Nachricht** field mandatory and
   label it "Kennzeichen + Woche (z. B. ZH 513 925 W3)".
2. Pre-fill the reference in the payment-request emails (plan Task 10) —
   after one test payment shows where TWINT puts `trxInfo`.

If it is still noisy, the sturdier route is a payment provider with
webhooks (Stripe or Payrexx), where the reference cannot be edited.

## Switching it off

Delete `TWINT_IMAP_USER` in Vercel and redeploy. The route answers
`skipped`; payments already recorded stay where they are.
