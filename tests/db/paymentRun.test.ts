import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { paymentHealth, paymentProblems } from "@/lib/payments/health";
import { paymentsOfMonth } from "@/lib/payments/queries";
import { runPayments, type PaymentRunDeps } from "@/lib/payments/run";
import type { LifecycleMailConfig } from "@/lib/rental/lifecycleMail";
import { seedOrganisation, seedRental } from "./fineHelpers";
import { rawMail } from "./paymentHelpers";

const mail: LifecycleMailConfig = { host: "h", port: 1, user: "u", pass: "p", from: "vr@zuriauto.ch", office: "office@zuriauto.ch" };
const at = (iso: string) => new Date(iso);
let orgId: string;
let sent: string[];
const run = (extra: Partial<PaymentRunDeps> = {}) =>
  runPayments({
    client: prisma,
    organisationId: orgId,
    fetchMails: async () => [],
    mail,
    baseUrl: "https://zuriauto.ch",
    now: at("2026-06-10T05:00:00Z"),
    verify: async () => true,
    checkMail: async () => null,
    send: async (_c, m) => void sent.push(m.subject),
    ...extra,
  });
const problems = (iso = "2026-06-10T06:00:00Z") => paymentProblems(prisma, orgId, at(iso)).then((h) => h.problems);

beforeEach(async () => {
  orgId = (await seedOrganisation()).id;
  sent = [];
});

describe("a run of the payments job", () => {
  it("is healthy while it runs, and stale when a run is missing", async () => {
    expect(await problems()).toEqual([]);
    expect(await run()).toMatchObject({ ok: true });
    // The longest gap between two planned runs is 14 hours.
    expect(await problems("2026-06-10T19:30:00Z")).toEqual([]);
    expect(await problems("2026-06-11T00:00:00Z")).toEqual(["READ_STALE"]);
  });

  it("tells the office once a day that TWINT cannot be read, until it can", async () => {
    const down = { fetchMails: async () => Promise.reject(new Error("bad login")) };
    expect(await run(down)).toMatchObject({ ok: false });
    await run(down);
    expect(sent).toEqual(["Achtung: TWINT-Zahlungen konnten nicht gelesen werden"]);
    expect(await problems()).toEqual(["READ_FAILED"]);
    await run({ now: at("2026-06-10T05:30:00Z") });
    expect(await problems()).toEqual([]);
  });

  it("stores the payments and warns when no email can be sent", async () => {
    await seedRental(orgId, { signedAt: at("2026-06-01T08:00:00Z") });
    const result = await run({ fetchMails: async () => [rawMail()], checkMail: async () => "535 Authentication failed" });
    expect(result).toMatchObject({ ok: true, summary: { booked: 1, notified: "failed" } });
    expect(await problems()).toEqual(["CANNOT_SEND"]);
    expect(sent).toEqual([]);
  });

  it("warns about an email that broke while it was stored", async () => {
    await run({ fetchMails: async () => [{ uid: 1, source: null as never }] });
    expect(await problems()).toEqual(["MAILS_FAILED"]);
  });
});

describe("the monthly totals", () => {
  it("count every TWINT payment in its Zurich month", async () => {
    const row = (externalId: string, paidAt: string, method: "TWINT" | "CASH" = "TWINT") => ({
      organisationId: orgId, externalId, paidAt: at(paidAt), method, amountCents: 10_000,
      status: externalId === "b" ? ("NEEDS_REVIEW" as const) : ("IGNORED" as const),
    });
    await prisma.payment.createMany({
      // 23:30 UTC on 31 May is already June in Zurich.
      data: [row("a", "2026-05-31T23:30:00Z"), row("b", "2026-06-10T10:00:00Z"), row("c", "2026-05-02T10:00:00Z"), row("d", "2026-06-11T10:00:00Z", "CASH")],
    });
    expect((await paymentHealth(prisma, orgId, at("2026-06-12T10:00:00Z"))).months).toEqual([
      { month: "2026-06", count: 2, amountCents: 20_000, reviewCount: 1 },
      { month: "2026-05", count: 1, amountCents: 10_000, reviewCount: 0 },
    ]);
    // The lines behind each total, and nobody else's.
    const lines = async (org: string, month: string) => (await paymentsOfMonth(prisma, org, month)).map((p) => p.paidAt);
    expect(await lines(orgId, "2026-06")).toEqual(["2026-06-10T10:00:00.000Z", "2026-05-31T23:30:00.000Z"]);
    expect(await lines(orgId, "2026-05")).toEqual(["2026-05-02T10:00:00.000Z"]);
    expect(await lines("another-company", "2026-06")).toEqual([]);
  });
});
