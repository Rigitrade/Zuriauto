/**
 * One run of the payments job: read TWINT's emails, book what is certain, ask
 * the office about the rest, and write down how it went. Called by the cron
 * and by "Check now" on the payments page; running twice does no harm.
 *
 * What went wrong is stored, not only logged: on 23.12.2026 the site could not
 * send a single email and nobody knew (lib/payments/health.ts shows it).
 */

import type { PrismaClient } from "@/generated/prisma/client";
import { mailLoginError, sendMail, type LifecycleMailConfig } from "@/lib/rental/lifecycleMail";
import { companyMail } from "@/lib/company/mailEnvelope";
import { loadCompanyIdentity } from "@/lib/company/load";
import { zurichDayString } from "@/lib/rental/passes";
import { twintPaymentPass } from "./twint/pass";
import { rejudgeWaiting } from "./twint/rejudge";
import type { RawMail } from "./twint/ingest";
import { notifyWaitingPayments } from "./waitingNotice";

const KEEP_MS = 90 * 24 * 3_600_000;

export interface PaymentRunDeps {
  client: PrismaClient;
  organisationId: string;
  fetchMails: () => Promise<RawMail[]>;
  mail: LifecycleMailConfig | null;
  baseUrl: string;
  now: Date;
  /** Injected by tests. */
  verify?: (raw: Buffer) => Promise<boolean>;
  checkMail?: (config: LifecycleMailConfig) => Promise<string | null>;
  send?: typeof sendMail;
}

export interface PaymentRunResult {
  ok: boolean;
  summary: Record<string, number | string>;
}

export async function runPayments(deps: PaymentRunDeps): Promise<PaymentRunResult> {
  const { client, organisationId, now } = deps;
  const mailError = deps.mail ? await (deps.checkMail ?? mailLoginError)(deps.mail) : "mail-not-configured";

  let summary: Record<string, number | string> = {};
  let readError: string | null = null;
  let failedMails = 0;
  try {
    // Before the new emails, so an older payment gets the older week.
    const rebooked = await rejudgeWaiting(client, organisationId);
    const counts = await twintPaymentPass({ client, fetchMails: deps.fetchMails, verify: deps.verify });
    failedMails = counts.failed;
    summary = { ...counts, rebooked };
  } catch (error) {
    // A mailbox that cannot be reached is reported, never swallowed.
    console.error("[payments] TWINT's emails could not be read:", error);
    readError = String(error).slice(0, 300);
  }

  await client.paymentRun.create({ data: { organisationId, at: now, readError, mailError, failedMails } });
  await client.paymentRun.deleteMany({ where: { organisationId, at: { lt: new Date(now.getTime() - KEEP_MS) } } });

  if (mailError) {
    console.error("[payments] the site cannot send email:", mailError);
    return { ok: !readError, summary: { ...summary, notified: "failed" } };
  }
  if (readError) {
    await tellReadFailed(deps, readError);
    return { ok: false, summary: { notified: 0 } };
  }
  try {
    const notified = await notifyWaitingPayments({
      client,
      organisationId,
      mail: deps.mail,
      baseUrl: deps.baseUrl,
      send: deps.send,
    });
    return { ok: true, summary: { ...summary, notified } };
  } catch (error) {
    // The payments are stored; the email goes out with the next run.
    console.error("[payments] the office could not be notified:", error);
    return { ok: true, summary: { ...summary, notified: "failed" } };
  }
}

/** One email a day while TWINT's mailbox cannot be read. */
async function tellReadFailed(deps: PaymentRunDeps, readError: string): Promise<void> {
  const { client, organisationId } = deps;
  const notice = { organisationId, kind: "PAYMENTS_NOT_READ", dedupeKey: zurichDayString(deps.now) };
  try {
    const mail = deps.mail ? companyMail(deps.mail, await loadCompanyIdentity(client, organisationId)) : null;
    if (!mail) return;
    const claimed = await client.officeNotice.createMany({ data: [notice], skipDuplicates: true });
    if (claimed.count === 0) return;
    await (deps.send ?? sendMail)(mail, {
      to: mail.office,
      subject: "Achtung: TWINT-Zahlungen konnten nicht gelesen werden",
      text: [
        "Die Website konnte das TWINT-Postfach nicht lesen. Neue Zahlungen fehlen im System, bis es wieder klappt.",
        "",
        "Häufigster Grund: Das Passwort des Postfachs wurde geändert.",
        `Meldung: ${readError}`,
        "",
        "Bitte vor den nächsten Zahlungserinnerungen (07:00) prüfen:",
        `${deps.baseUrl.replace(/\/$/, "")}/admin/payments/?tab=review`,
      ].join("\n"),
    });
    await client.officeNotice.updateMany({ where: notice, data: { sentAt: deps.now } });
  } catch (error) {
    console.error("[payments] the office could not be told:", error);
  }
}
