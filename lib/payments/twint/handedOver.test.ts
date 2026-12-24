import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { unpackHandedOver } from "./handedOver";

const inner = (date: string, body: string) =>
  `From: no-reply@twintpay.ch\r\nTo: info@zuriauto.ch\r\nSubject: Transaktion\r\nDate: ${date}\r\n\r\n${body}`;

const attach = (mail: string) =>
  `--b\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\n${mail}\r\n`;

const message = Buffer.from(
  `From: info@zuriauto.ch\r\nTo: pay@zuriauto.ch\r\nSubject: old payments\r\nMIME-Version: 1.0\r\n` +
    `Content-Type: multipart/mixed; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nhello\r\n` +
    attach(inner("Tue, 03 Nov 2026 08:41:08 +0100", "before")) +
    attach(inner("Thu, 05 Nov 2026 17:17:06 +0100", "after")) +
    `--b--\r\n`
);

const expected = {
  messageId: "<x@zuriauto.ch>",
  sha256: createHash("sha256").update(message).digest("hex"),
  since: new Date("2026-11-05T00:00:00+01:00"),
};

describe("unpackHandedOver", () => {
  it("gives the attached emails, those from before the start date only as history", async () => {
    const mails = await unpackHandedOver(message, expected);
    expect(mails).toHaveLength(2);
    expect(mails[0]).toMatchObject({ uid: null, handedOver: true, history: true });
    expect(mails[0].source.toString()).toContain("before");
    expect(mails[1]).toMatchObject({ uid: null, handedOver: true });
    expect(mails[1].history).toBeUndefined();
    expect(mails[1].source.toString()).toContain("after");
  });

  it("gives nothing when a single byte differs", async () => {
    const forged = Buffer.from(message.toString().replace("after", "aFter"));
    expect(await unpackHandedOver(forged, expected)).toEqual([]);
  });

  it("does not accept another message under the live settings", async () => {
    expect(await unpackHandedOver(message)).toEqual([]);
  });
});
