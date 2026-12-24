import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { twintPaymentPass } from "@/lib/payments/twint/pass";
import { seedOrganisation, seedRental } from "./fineHelpers";
import { rawMail } from "./paymentHelpers";

describe("twintPaymentPass", () => {
  it("counts each outcome, and one bad mail does not stop the others", async () => {
    const org = await seedOrganisation();
    await seedRental(org.id, { signedAt: new Date("2026-06-01T08:00:00Z") });
    const broken = { uid: 9, source: Buffer.from("not an email at all") };

    const counts = await twintPaymentPass({
      client: prisma,
      fetchMails: async () => [rawMail({}, 1), rawMail({}, 1), broken],
      verify: async (raw) => raw.toString().startsWith("From:"),
    });

    expect(counts).toEqual({ booked: 1, review: 0, duplicate: 1, unsigned: 1, unreadable: 0, "other-store": 0, history: 0, failed: 0 });
  });

  it("accepts a handed-over email without TWINT's signature, once, and no other", async () => {
    const org = await seedOrganisation();
    await seedRental(org.id, { signedAt: new Date("2026-06-01T08:00:00Z") });
    const run = (mails: ReturnType<typeof rawMail>[]) =>
      twintPaymentPass({ client: prisma, fetchMails: async () => mails, verify: async () => false });

    expect(await run([rawMail({}, 1)])).toMatchObject({ unsigned: 1, booked: 0, review: 0 });
    const first = await run([{ ...rawMail({}, 1), uid: null, handedOver: true }]);
    expect(first.unsigned).toBe(0);
    expect(first.booked + first.review).toBe(1);
    expect(await run([{ ...rawMail({}, 1), uid: null, handedOver: true }])).toMatchObject({ duplicate: 1 });
    expect(await prisma.payment.count()).toBe(1);
  });
});
