import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { applyPaymentAction } from "@/lib/payments/actions";
import { paymentGuesses } from "@/lib/payments/guess";
import { ingestMail } from "@/lib/payments/twint/ingest";
import { rejudgeWaiting } from "@/lib/payments/twint/rejudge";
import { notifyWaitingPayments } from "@/lib/payments/waitingNotice";
import type { LifecycleMailConfig } from "@/lib/rental/lifecycleMail";
import { seedOrganisation, seedRental } from "./fineHelpers";
import { rawMail } from "./paymentHelpers";

/** TWINT's emails since November 2026: a typed name and a plate, no contact. */

const actor = { id: "u1", displayName: "Office" };
let orgId: string;
let rentalId: string;

const mail = (name: string, date: string, n: number, extra: Parameters<typeof rawMail>[0] = {}) =>
  rawMail(
    { name: [name], contact: [], message: ["ZH513925"], date, transaction: `0f0e0d0c-aaaa-bbbb-cccc-00000000000${n}`, ...extra },
    n
  );
const ingest = (m: ReturnType<typeof rawMail>) =>
  ingestMail({ client: prisma, organisationId: orgId, verify: async () => true }, m);
const paidWeeks = async () =>
  (await prisma.charge.findMany({ where: { rentalId, status: "PAID" }, orderBy: { weekNumber: "asc" } })).map((c) => c.weekNumber);

beforeEach(async () => {
  orgId = (await seedOrganisation()).id;
  rentalId = (await seedRental(orgId, { signedAt: new Date("2026-06-01T08:00:00Z") })).id;
});

describe("a payer known by family name", () => {
  it("books the oldest open week when plate, family name and amount agree", async () => {
    expect(await ingest(mail("Meier", "10.06.2026, 12:00", 1))).toBe("booked");
    expect(await prisma.payment.findFirstOrThrow()).toMatchObject({ matchedBy: "holder+name+amount" });
    expect(await paidWeeks()).toEqual([1]);
  });

  it("waits when the amount is not a week's, or only the first name was typed", async () => {
    expect(await ingest(mail("Meier", "10.06.2026, 12:00", 1, { amount: "CHF 440.00" }))).toBe("review");
    expect(await ingest(mail("Anna", "10.06.2026, 12:00", 2))).toBe("review");
    expect(await paidWeeks()).toEqual([]);
  });

  it("does not let a name outweigh a contact we do not know", async () => {
    expect(await ingest(mail("Meier", "10.06.2026, 12:00", 1, { contact: ["stranger@example.ch"] }))).toBe("review");
  });
});

describe("somebody else pays", () => {
  it("guesses one week each, oldest first, and books nothing by itself", async () => {
    await ingest(mail("Ahmed", "10.06.2026, 12:00", 2));
    await ingest(mail("Ahmed", "03.06.2026, 12:00", 1));
    const guesses = await paymentGuesses(prisma, orgId);
    const payments = await prisma.payment.findMany({ orderBy: { paidAt: "asc" } });
    expect(payments.map((p) => guesses.get(p.id)?.weekNumber)).toEqual([1, 2]);
    expect(await paidWeeks()).toEqual([]);
  });

  it("books the guess when the office confirms it", async () => {
    await ingest(mail("Ahmed", "10.06.2026, 12:00", 1));
    const [[paymentId, guess]] = [...(await paymentGuesses(prisma, orgId))];
    const body = { action: "book" as const, rentalId: guess.rentalId, chargeId: guess.chargeId };
    expect(await applyPaymentAction(prisma, paymentId, body, actor)).toEqual({ ok: true });
    expect(await paidWeeks()).toEqual([1]);
    expect((await paymentGuesses(prisma, orgId)).size).toBe(0);
  });

  it("guesses nothing when no week costs that much", async () => {
    await ingest(mail("Ahmed", "10.06.2026, 12:00", 1, { amount: "CHF 100.00" }));
    expect((await paymentGuesses(prisma, orgId)).size).toBe(0);
  });
});

describe("rejudgeWaiting", () => {
  it("books what is recognised since, but never what the office undid", async () => {
    await prisma.customer.updateMany({ data: { lastName: "Unbekannt" } });
    await ingest(mail("Meier", "10.06.2026, 12:00", 1));
    expect(await rejudgeWaiting(prisma, orgId)).toBe(0);
    await prisma.customer.updateMany({ data: { lastName: "Meier" } });
    expect(await rejudgeWaiting(prisma, orgId)).toBe(1);
    expect(await paidWeeks()).toEqual([1]);

    const { id } = await prisma.payment.findFirstOrThrow();
    await applyPaymentAction(prisma, id, { action: "undo" }, actor);
    await prisma.payment.update({ where: { id }, data: { reviewReason: "PAYER_MISMATCH" } });
    expect(await rejudgeWaiting(prisma, orgId)).toBe(0);
    expect(await paidWeeks()).toEqual([]);
  });
});

describe("notifyWaitingPayments", () => {
  const config: LifecycleMailConfig = { host: "h", port: 1, user: "u", pass: "p", from: "vr@zuriauto.ch", office: "office@zuriauto.ch" };

  it("writes the office once per payment, with the guess, and again only after a failure", async () => {
    await ingest(mail("Ahmed", "10.06.2026, 12:00", 1));
    const sent: { to: string; subject: string; text: string }[] = [];
    const run = (fail = false) =>
      notifyWaitingPayments({
        client: prisma,
        organisationId: orgId,
        mail: config,
        baseUrl: "https://zuriauto.ch/",
        send: async (_c, m) => {
          if (fail) throw new Error("smtp");
          sent.push(m);
        },
      });

    await expect(run(true)).rejects.toThrow("smtp");
    expect(await run()).toBe(1);
    expect(await run()).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "office@zuriauto.ch", subject: "1 TWINT-Zahlung bitte bestätigen" });
    expect(sent[0].text).toContain("bezahlt von «Ahmed»");
    expect(sent[0].text).toContain("Vermutung: Anna Meier, ZH 513 925, Woche 1");
  });
});
