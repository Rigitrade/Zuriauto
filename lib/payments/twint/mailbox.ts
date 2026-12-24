/**
 * TWINT's emails, fetched read-only.
 *
 * Read-only is the point: the mailbox is the office's, and a payment the site
 * failed to store must still be there for the next run — so nothing is
 * flagged as seen, moved or deleted. Each run re-reads the last
 * `lookbackDays`; the unique transaction number makes that harmless, and a
 * handful of emails a day makes it cheap.
 *
 * Every folder is read, not only the inbox: a payment email the spam filter
 * or somebody's click moved away is still a payment. The signature check
 * decides what is TWINT's, not the folder. Outside the spam folder any sender
 * with "twint" in it counts, so that a new sender address shows up as an email
 * nothing was booked from instead of going unnoticed.
 */

import { ImapFlow } from "imapflow";
import { TWINT_SENDER } from "./authentic";
import { HANDED_OVER, unpackHandedOver } from "./handedOver";
import type { RawMail } from "./ingest";

export interface MailboxConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  mailbox: string;
  lookbackDays: number;
}

export function readMailboxConfig(
  env: Record<string, string | undefined> = process.env
): MailboxConfig | null {
  const user = env.TWINT_IMAP_USER?.trim();
  const pass = env.TWINT_IMAP_PASS;
  if (!user || !pass) return null;
  return {
    host: env.TWINT_IMAP_HOST?.trim() || "imap.hostinger.com",
    port: Number(env.TWINT_IMAP_PORT || 993),
    user,
    pass,
    mailbox: env.TWINT_IMAP_MAILBOX?.trim() || "INBOX",
    lookbackDays: Number(env.TWINT_LOOKBACK_DAYS || 14),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** IMAP matches part of the address. */
const ANY_TWINT = "twint";
const NOT_RECEIVED = new Set(["\\Sent", "\\Drafts"]);

export async function fetchTwintMails(config: MailboxConfig, now: Date): Promise<RawMail[]> {
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: true,
    auth: { user: config.user, pass: config.pass },
    logger: false,
  });
  // A connection that drops after login is emitted as "error". Unheard, Node
  // throws it as an uncaught exception and the whole run goes down with it;
  // heard, the command in flight rejects and the run fails like any other.
  let dropped: Error | null = null;
  client.on("error", (error: Error) => {
    dropped ??= error;
  });
  await client.connect();
  const since = new Date(now.getTime() - config.lookbackDays * DAY_MS);
  const mails: RawMail[] = [];
  try {
    const lock = await client.getMailboxLock(config.mailbox, { readOnly: true });
    try {
      const uids = (await client.search({ from: ANY_TWINT, since }, { uid: true })) || [];
      if (uids.length > 0) {
        for await (const message of client.fetch(uids.join(","), { source: true }, { uid: true })) {
          if (message.source) mails.push({ uid: message.uid, source: message.source });
        }
      }
      const handedOver =
        (await client.search({ header: { "message-id": HANDED_OVER.messageId }, since }, { uid: true })) || [];
      if (handedOver.length > 0) {
        for await (const message of client.fetch(handedOver.join(","), { source: true }, { uid: true })) {
          if (message.source) mails.push(...(await unpackHandedOver(message.source)));
        }
      }
    } finally {
      lock.release();
    }
    for (const folder of await client.list()) {
      if (folder.path === config.mailbox || NOT_RECEIVED.has(folder.specialUse ?? "") || folder.flags?.has("\\Noselect")) continue;
      const from = folder.specialUse === "\\Junk" ? TWINT_SENDER : ANY_TWINT;
      const other = await client.getMailboxLock(folder.path, { readOnly: true }).catch((error: unknown) => {
        // One folder that will not open must not cost the inbox its payments.
        if (dropped) throw error;
        console.error(`[twint] folder ${folder.path} could not be opened:`, error);
        return null;
      });
      if (!other) continue;
      try {
        const uids = (await client.search({ from, since }, { uid: true })) || [];
        if (uids.length === 0) continue;
        for await (const message of client.fetch(uids.join(","), { source: true }, { uid: true })) {
          // A UID means something only in its own folder.
          if (message.source) mails.push({ uid: null, source: message.source });
        }
      } finally {
        other.release();
      }
    }
    return mails;
  } catch (error) {
    // The drop is the cause; "Connection not available" is only its echo.
    throw dropped ?? error;
  } finally {
    // LOGOUT on a dropped connection throws as well, and must not hide why.
    await client.logout().catch(() => client.close());
  }
}
