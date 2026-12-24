/**
 * The payments from before pay@ existed, handed over once by the office.
 *
 * On 22.12.2026 Mr Ahmed sent the TWINT emails info@ had received to pay@,
 * attached to one message. Outlook rebuilt them on the way and dropped
 * TWINT's signature, so the usual check cannot pass. They are accepted
 * without it, but only out of this one message, byte for byte: its hash was
 * taken after all 73 had been read and compared. Nobody can send another
 * message that has it, so this opens nothing for later emails.
 */

import { createHash } from "node:crypto";
import { simpleParser } from "mailparser";
import type { RawMail } from "./ingest";

export interface HandedOver {
  messageId: string;
  sha256: string;
  /** Older payments are only kept to look up: the weeks before are settled. */
  since: Date;
}

export const HANDED_OVER: HandedOver = {
  messageId: "<032a01dd925d$01e1ec20$05a5c460$@zuriauto.ch>",
  sha256: "104f5d7cfb7d34077fc0c47e88776ccff92fcce8f981129467912892200a9677",
  since: new Date("2026-11-05T00:00:00+01:00"),
};

/** The attached TWINT emails, or none when this is not that exact message. */
export async function unpackHandedOver(source: Buffer, expected: HandedOver = HANDED_OVER): Promise<RawMail[]> {
  if (createHash("sha256").update(source).digest("hex") !== expected.sha256) return [];
  const outer = await simpleParser(source);
  const mails: RawMail[] = [];
  for (const attachment of outer.attachments) {
    if (attachment.contentType !== "message/rfc822") continue;
    const { date } = await simpleParser(attachment.content);
    if (!date) continue;
    mails.push({ uid: null, source: attachment.content, handedOver: true, ...(date < expected.since ? { history: true } : {}) });
  }
  return mails;
}
