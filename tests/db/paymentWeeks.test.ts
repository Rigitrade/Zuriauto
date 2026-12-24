import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { rentalAccount } from "@/lib/payments/account";
import { applyPaymentAction } from "@/lib/payments/actions";
import { paymentGuesses } from "@/lib/payments/guess";
import { paymentList } from "@/lib/payments/queries";
import { paymentReview } from "@/lib/payments/review";
import { ingestMail } from "@/lib/payments/twint/ingest";
import { notifyWaitingPayments } from "@/lib/payments/waitingNotice";
import { seedOrganisation, seedRental } from "./fineHelpers";
import { rawMail } from "./paymentHelpers";

/** One payment for several weeks, the review screen, and the old payments. */

const actor = { id: "u1", displayName: "Office" };
const now = new Date("2026-06-20T10:00:00Z");
let orgId: string;
let rentalId: string;

const ingest = (amount: string, n: number, extra: { history?: true; name?: string; store?: string } = {}) =>
  ingestMail(
    { client: prisma, organisationId: orgId, verify: async () => true },
    {
      ...rawMail(
        {
          name: [extra.name ?? "Ahmed"],
          contact: [],
          message: ["ZH513925"],
          date: "10.06.2026, 12:00",
          amount,
          ...(extra.store ? { store: extra.store } : {}),
          transaction: `0f0e0d0c-aaaa-bbbb-cccc-00000000000${n}`,
        },
        n
      ),
      ...(extra.history ? { history: true as const } : {}),
    }
  );
const weeks = () => prisma.charge.findMany({ where: { rentalId, weekNumber: { gte: 1 } }, orderBy: { weekNumber: "asc" } });
const paid = async () => (await weeks()).filter((c) => c.status === "PAID").map((c) => c.weekNumber);
const book = async (paymentId: string, numbers: number[], depositCents = 0) => {
  const all = await weeks();
  const [chargeId, ...extraChargeIds] = numbers.map((n) => all.find((c) => c.weekNumber === n)!.id);
  return applyPaymentAction(prisma, paymentId, { action: "book", rentalId, chargeId, extraChargeIds, depositCents }, actor);
};
const onlyPayment = () => prisma.payment.findFirstOrThrow();

beforeEach(async () => {
  orgId = (await seedOrganisation()).id;
  rentalId = (await seedRental(orgId, { signedAt: new Date("2026-06-01T08:00:00Z") })).id;
});

describe("one payment for several weeks", () => {
  it("pays each week, shows it on the account, and undo gives all of them back as they were", async () => {
    await ingest("CHF 1000.00", 1);
    await prisma.charge.updateMany({ where: { rentalId, weekNumber: 2 }, data: { status: "REMINDED" } });
    const before = (await weeks()).map((c) => c.status);
    const { id } = await onlyPayment();

    expect(await book(id, [1, 2])).toEqual({ ok: true });
    expect(await paid()).toEqual([1, 2]);
    const account = (await rentalAccount(prisma, rentalId, now))!;
    expect(account.items.filter((i) => i.paidBy?.paymentId === id).map((i) => i.weekNumber)).toEqual([1, 2]);
    expect(account.credits.map((c) => c.amountCents)).toEqual([10_000]);
    expect((await paymentList(prisma, orgId, "booked"))[0].weekNumbers).toEqual([1, 2]);

    expect(await applyPaymentAction(prisma, id, { action: "undo" }, actor)).toEqual({ ok: true });
    expect((await weeks()).map((c) => c.status)).toEqual(before);
    expect(await onlyPayment()).toMatchObject({ status: "NEEDS_REVIEW", chargeId: null, extraChargeIds: [] });
  });

  it("takes all the weeks or none", async () => {
    await ingest("CHF 1000.00", 1);
    const { id } = await onlyPayment();
    await prisma.charge.updateMany({ where: { rentalId, weekNumber: 2 }, data: { status: "PAID" } });
    expect(await book(id, [1, 2])).toMatchObject({ ok: false, code: "conflict" });
    expect(await paid()).toEqual([2]);
    expect(await onlyPayment()).toMatchObject({ status: "NEEDS_REVIEW" });
  });

  it("refuses more than was paid, the same week twice, and another rental's week", async () => {
    await ingest("CHF 900.00", 1);
    const { id } = await onlyPayment();
    expect(await book(id, [1, 2, 3])).toMatchObject({ code: "bad-request" });
    expect(await book(id, [1, 2], 10_000)).toMatchObject({ code: "bad-request" });
    expect(await book(id, [1, 1])).toMatchObject({ code: "bad-request" });
    const [first] = await weeks();
    const body = { action: "book" as const, rentalId, chargeId: first.id, extraChargeIds: ["not-of-this-rental"] };
    expect(await applyPaymentAction(prisma, id, body, actor)).toMatchObject({ code: "bad-request" });
    expect(await paid()).toEqual([]);
  });

  it("is guessed when the oldest weeks add up, and not when the deposit could too", async () => {
    await ingest("CHF 900.00", 1);
    expect([...(await paymentGuesses(prisma, orgId)).values()][0]).toMatchObject({ weekNumbers: [1, 2] });
    // One week and the deposit now cost the same as two weeks.
    await prisma.rental.update({ where: { id: rentalId }, data: { depositCents: 45_000 } });
    expect((await paymentGuesses(prisma, orgId)).size).toBe(0);
  });
});

describe("the review screen", () => {
  it("puts a renter's waiting payments next to the open weeks and what is booked", async () => {
    await ingest("CHF 450.00", 1, { name: "Meier" });
    await ingest("CHF 900.00", 2);
    const [group, ...rest] = await paymentReview(prisma, orgId, now);
    expect(rest).toEqual([]);
    expect(group).toMatchObject({ rentalId, renterName: "Anna Meier", plate: "ZH 513 925", depositOutstandingCents: 50_000 });
    expect(group.booked).toMatchObject([{ amountCents: 45_000, automatic: true, weeks: [{ weekNumber: 1 }] }]);
    expect(group.weeks[0].weekNumber).toBe(2);
    // Week 3 begins on 15.06., within the seven days a payment may be ahead.
    expect(group.waiting[0].suggested).toEqual(group.weeks.slice(0, 2).map((w) => w.chargeId));
  });
});

describe("payments from before the system", () => {
  it("are kept once to look up, and touch nothing", async () => {
    expect(await ingest("CHF 450.00", 1, { history: true, name: "Meier", store: "Former name" })).toBe("history");
    expect(await ingest("CHF 450.00", 1, { history: true, name: "Meier" })).toBe("duplicate");
    expect(await paid()).toEqual([]);
    expect(await paymentReview(prisma, orgId, now)).toEqual([]);
    expect(await paymentList(prisma, orgId, "history")).toMatchObject([{ status: "IGNORED", payerName: "Meier", rentalId: null }]);
    const mail = { host: "h", port: 1, user: "u", pass: "p", from: "a@b.ch", office: "o@b.ch" };
    expect(await notifyWaitingPayments({ client: prisma, organisationId: orgId, mail, baseUrl: "https://x.ch" })).toBe(0);
  });
});
