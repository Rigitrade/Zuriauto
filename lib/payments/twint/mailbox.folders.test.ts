import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

/** A mailbox with several folders; `searches` records who was looked for where. */
const searches: string[] = [];
const FOLDERS = [
  { path: "INBOX", specialUse: "\\Inbox", flags: new Set<string>() },
  { path: "INBOX.Sent", specialUse: "\\Sent", flags: new Set<string>() },
  { path: "INBOX.Junk", specialUse: "\\Junk", flags: new Set<string>() },
  { path: "INBOX.Broken", flags: new Set<string>() },
  { path: "INBOX.Trash", specialUse: "\\Trash", flags: new Set<string>() },
];
class Folders extends EventEmitter {
  open = "";
  async connect() {}
  async logout() {}
  close() {}
  async list() {
    return FOLDERS;
  }
  async getMailboxLock(path: string) {
    if (path === "INBOX.Broken") throw new Error("cannot open");
    this.open = path;
    return { release() {} };
  }
  async search(query: { from?: string }) {
    if (!query.from) return [];
    searches.push(`${this.open}:${query.from}`);
    return [7];
  }
  async *fetch() {
    yield { uid: 7, source: Buffer.from(this.open) };
  }
}
vi.mock("imapflow", () => ({ ImapFlow: vi.fn(() => new Folders()) }));
const { fetchTwintMails } = await import("./mailbox");

describe("fetchTwintMails, folder by folder", () => {
  it("finds a payment wherever it was moved, and skips a folder that will not open", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const mails = await fetchTwintMails(
      { host: "h", port: 993, user: "u", pass: "p", mailbox: "INBOX", lookbackDays: 14 },
      new Date()
    );
    quiet.mockRestore();
    expect(mails.map((m) => [m.uid, m.source.toString()])).toEqual([
      [7, "INBOX"],
      [null, "INBOX.Junk"],
      [null, "INBOX.Trash"],
    ]);
    // In spam only TWINT's own address, or every scam would be listed.
    expect(searches).toEqual(["INBOX:twint", "INBOX.Junk:no-reply@twintpay.ch", "INBOX.Trash:twint"]);
  });
});
