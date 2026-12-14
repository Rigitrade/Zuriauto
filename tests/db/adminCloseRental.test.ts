import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/admin/rentals/[id]/close/route";
import { GET as fleetGet } from "@/app/api/fleet/route";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/admin/password";
import { ADMIN_COOKIE, issueAdminSession } from "@/lib/admin/session";
import { persistPickup, type PickupUpload } from "@/lib/rental/persistPickup";
import type { ContractDetails } from "@/lib/rental/schema";
import { createMemoryStore } from "@/lib/storage";
import { persistReturn } from "@/lib/rental/persistReturn";
import type { ReturnDetails } from "@/lib/rental/returnSchema";

/** The renter's own answers; the tests below vary only the settlement. */
const returnDetails: ReturnDetails = {
  vehicleId: "prius-zh513925",
  mileageKm: 121_450,
  papersInside: "yes",
  keyReturned: "yes",
  boltRemoved: "yes",
  fuelLevel: "1/2",
  cleanliness: "clean",
  damages: "",
  tickets: "no",
  ticketsNote: "",
  fullyPaid: "yes",
  paymentMethods: ["twint"],
  paidOn: "2026-09-14",
  hasDuePayment: "no",
  dueDate: "",
  depositBack: "yes",
  lastName: "Meier",
  firstName: "Anna",
  email: "anna@example.ch",
  place: "Zurich",
};
import { ensureOrganisation, seedFleet } from "@/prisma/seed";

const SECRET = "test-admin-secret";

const details: ContractDetails = {
  vehicleId: "prius-zh513925",
  mileageKm: 120_000,
  fuelLevel: "3/4",
  existingDamage: "",
  terms: {
    type: "WEEKLY",
    startAt: "2026-08-17T08:00:00.000Z",
    paymentMethod: "twint",
    totalWeeks: 1,
    weeklyAmountCents: 45_000,
    depositCents: 50_000,
  },
  lastName: "Meier",
  firstName: "Anna",
  birthDate: "1990-04-12",
  street: "Bahnhofstrasse 1",
  postalCode: "8001",
  city: "Zürich",
  country: "Switzerland",
  mobile: "079 123 45 67",
  email: "anna@example.ch",
  gtcAccepted: true,
  gtcVersion: "2026-07-31",
  gtcLanguage: "de",
  acceptedAt: "2026-08-17T08:00:00.000Z",
  truthfulInfoConfirmedAt: "2026-08-17T08:00:10.000Z",
  deceptionNoticeConfirmedAt: "2026-08-17T08:00:20.000Z",
  place: "Zurich",
};

const uploads: PickupUpload[] = [
  { kind: "SIGNATURE", body: new Uint8Array([6]), contentType: "image/png" },
];

async function signedInCookie(): Promise<string> {
  const org = await ensureOrganisation(prisma);
  const user = await prisma.adminUser.upsert({
    where: { organisationId_username: { organisationId: org.id, username: "ahmed" } },
    update: {},
    create: {
      organisationId: org.id,
      username: "ahmed",
      displayName: "Eng Ahmed",
      role: "staff",
      passwordHash: await hashPassword("Sommer2026!"),
    },
    select: { id: true },
  });
  return issueAdminSession(user.id);
}

async function request(signed = true): Promise<Request> {
  return new Request("https://zuriauto.ch/api/admin/rentals/x/close/", {
    method: "POST",
    headers: signed ? { cookie: `${ADMIN_COOKIE}=${await signedInCookie()}` } : {},
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function activeRental() {
  const org = await ensureOrganisation(prisma);
  await seedFleet(prisma, org.id);
  const saved = await persistPickup({
    organisationId: org.id,
    details,
    vehicleSlug: details.vehicleId,
    uploads,
    pdf: { body: new Uint8Array([7]) },
    store: createMemoryStore(),
  });
  return saved;
}

async function fleetSlugs(): Promise<string[]> {
  // The public picker's default scope: available cars only.
  const body = await (
    await fleetGet(new Request("https://zuriauto.ch/api/fleet/"))
  ).json();
  return body.vehicles.map((v: { id: string }) => v.id);
}

/**
 * A return submitted before returns closed their own rentals, still waiting.
 *
 * Until 2026-09-30 a return left the rental in RETURN_SUBMITTED and the car
 * `rented`, and the office's close raised the declared balance. Those rentals
 * are still in the database, so the close must still settle them. Built by
 * recording a return today and winding it back to that state: the addendum
 * stays, the close it made is undone.
 */
async function returnedRentalOwing(
  owing: { dueAmountChf?: number; dueDate?: string }
): Promise<string> {
  const saved = await activeRental();
  const store = createMemoryStore();
  await persistReturn({
    organisationId: (await ensureOrganisation(prisma)).id,
    details: {
      ...returnDetails,
      hasDuePayment: owing.dueAmountChf === undefined ? "no" : "yes",
      dueAmountChf: owing.dueAmountChf,
      dueDate: owing.dueDate ?? "",
    },
    vehicleSlug: details.vehicleId,
    returnNumber: "ZR-20260914-513925-TEST",
    uploads: [
      { kind: "SIGNATURE", body: new Uint8Array([10]), contentType: "image/png" },
    ],
    pdf: { body: new Uint8Array([11]) },
    store,
  });
  await prisma.$transaction([
    prisma.charge.deleteMany({ where: { rentalId: saved.rentalId, weekNumber: 0 } }),
    prisma.rentalEvent.deleteMany({
      where: { rentalId: saved.rentalId, type: "rental.closed.return" },
    }),
    prisma.rental.update({
      where: { id: saved.rentalId },
      data: { status: "RETURN_SUBMITTED" },
    }),
    prisma.car.updateMany({
      where: { slug: details.vehicleId },
      data: { status: "rented" },
    }),
  ]);
  return saved.rentalId;
}

describe("POST /api/admin/rentals/[id]/close", () => {
  beforeEach(() => {
    process.env.ADMIN_SECRET = SECRET;
  });

  it("refuses an unfenced request", async () => {
    const saved = await activeRental();
    const response = await POST(await request(false), params(saved.rentalId));
    expect(response.status).toBe(401);
    expect(
      (await prisma.rental.findUniqueOrThrow({ where: { id: saved.rentalId } }))
        .status
    ).toBe("ACTIVE");
  });

  it("completes the rental and frees the car", async () => {
    const saved = await activeRental();
    expect(await fleetSlugs()).not.toContain("prius-zh513925");

    const response = await POST(await request(), params(saved.rentalId));
    expect(response.status).toBe(200);

    const rental = await prisma.rental.findUniqueOrThrow({
      where: { id: saved.rentalId },
    });
    expect(rental.status).toBe("COMPLETED");

    // The thing the office actually needs: the car is offerable again.
    expect(await fleetSlugs()).toContain("prius-zh513925");
  });

  it("records the close as an override, not a return", async () => {
    const saved = await activeRental();
    await POST(await request(), params(saved.rentalId));

    const events = await prisma.rentalEvent.findMany({
      where: { rentalId: saved.rentalId },
      orderBy: { createdAt: "asc" },
    });
    // pickup.completed, then the manual close — so a reconciliation can tell
    // this apart from a rental closed by the return flow.
    expect(events.map((event) => event.type)).toContain("rental.closed.manual");
  });

  it("stops chasing the weekly charges of a rental closed by hand", async () => {
    // Unchanged by returns closing their own rentals: the office closing one
    // still means the chasing stops.
    const saved = await activeRental();
    await POST(await request(), params(saved.rentalId));

    const { weeklyChargePass } = await import("@/lib/rental/scheduler");
    const issued = await weeklyChargePass({
      client: prisma,
      now: new Date("2026-09-30T12:00:00.000Z"),
      baseUrl: "https://example.test",
      mail: null,
    });
    expect(issued).toBe(0);
  });

  it("refuses a return submitted after the rental was closed", async () => {
    const saved = await activeRental();
    await POST(await request(), params(saved.rentalId));

    const result = await persistReturn({
      organisationId: (await ensureOrganisation(prisma)).id,
      details: returnDetails,
      vehicleSlug: details.vehicleId,
      returnNumber: "ZR-20260914-513925-LATE",
      uploads: [],
      pdf: { body: new Uint8Array([11]) },
      store: createMemoryStore(),
    });
    expect(result).toEqual({ recorded: false, reason: "no-open-rental" });
  });

  it("refuses a second close", async () => {
    const saved = await activeRental();
    await POST(await request(), params(saved.rentalId));
    const again = await POST(await request(), params(saved.rentalId));
    // Says so rather than reporting success for work it did not do.
    expect(again.status).toBe(409);
  });

  it("answers 404 for a rental that does not exist", async () => {
    await ensureOrganisation(prisma);
    const response = await POST(await request(), params("ckdoesnotexist"));
    expect(response.status).toBe(404);
  });

  it("leaves the contract and its assets in place", async () => {
    const saved = await activeRental();
    await POST(await request(), params(saved.rentalId));

    // Closing a rental is not deleting a record: the contract is a commercial
    // document with its own ten-year retention.
    expect(
      await prisma.contract.count({ where: { rentalId: saved.rentalId } })
    ).toBe(1);
    expect(
      await prisma.asset.count({ where: { contractId: saved.contractId } })
    ).toBe(1);
  });
});

/**
 * The settlement the renter declared has to become something the system will
 * chase. Until this existed, "I still owe 200 francs, due the 30th" was text
 * inside a PDF: no Charge, so no reminder, no office alert, nothing.
 *
 * A return now raises it itself when it closes the rental (see
 * tests/db/persistReturn.test.ts). These cover the returns recorded before
 * that, which are still waiting for this close.
 */
/** A close carrying the time the car came back, as the Rentals page sends it. */
async function requestAt(endedAt: string): Promise<Request> {
  return new Request("https://zuriauto.ch/api/admin/rentals/x/close/", {
    method: "POST",
    headers: {
      cookie: `${ADMIN_COOKIE}=${await signedInCookie()}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ endedAt }),
  });
}

describe("closing with the time the car came back (owner, 14.12.2026)", () => {
  beforeEach(() => {
    process.env.ADMIN_SECRET = SECRET;
  });

  // Handed over Monday 17.08.2026, 10:00 in Zurich (CEST).
  const START = new Date("2026-08-17T08:00:00.000Z");

  /** A weekly rental from START; `running` is one signed with no end. */
  async function weeklyRental(running = false): Promise<string> {
    const saved = await activeRental();
    await prisma.rental.update({
      where: { id: saved.rentalId },
      data: { startAt: START, ...(running ? { endAt: null } : {}) },
    });
    return saved.rentalId;
  }

  it("ends a running rental at the typed Zurich time, not at the click", async () => {
    const rentalId = await weeklyRental(true);
    const response = await POST(await requestAt("2026-08-23T19:30"), params(rentalId));
    expect(response.status).toBe(200);

    const rental = await prisma.rental.findUniqueOrThrow({ where: { id: rentalId } });
    expect(rental.status).toBe("COMPLETED");
    // 19:30 CEST is 17:30Z.
    expect(rental.endAt?.toISOString()).toBe("2026-08-23T17:30:00.000Z");
  });

  it("dates the close to the typed time and keeps the moment of the click", async () => {
    const rentalId = await weeklyRental();
    const before = (await prisma.rental.findUniqueOrThrow({ where: { id: rentalId } })).endAt;
    const response = await POST(await requestAt("2026-08-23T19:30"), params(rentalId));
    expect(response.status).toBe(200);

    // A rental with an agreed end keeps the one it signed for, as every
    // close does; the close event below is what billing and fines read.
    const rental = await prisma.rental.findUniqueOrThrow({ where: { id: rentalId } });
    expect(rental.endAt?.toISOString()).toBe(before?.toISOString());

    // The close event is dated to the return, which is what the weeks owed
    // are counted to, and keeps the real moment of the click beside it.
    const close = await prisma.rentalEvent.findFirstOrThrow({
      where: { rentalId, type: "rental.closed.manual" },
    });
    expect(close.createdAt.toISOString()).toBe("2026-08-23T17:30:00.000Z");
    const payload = close.payload as { recordedAt?: string };
    expect(payload.recordedAt).toBeDefined();
    expect(new Date(payload.recordedAt!).getTime()).toBeGreaterThan(
      close.createdAt.getTime()
    );
    expect(await fleetSlugs()).toContain("prius-zh513925");
  });

  it("leaves a week that began after the return for the office to decide", async () => {
    const rentalId = await weeklyRental();
    const org = await ensureOrganisation(prisma);
    // The daily run added week 2 on Monday morning; the car had come back on
    // Sunday evening and was only closed afterwards.
    await prisma.charge.create({
      data: {
        organisationId: org.id,
        rentalId,
        weekNumber: 2,
        dueDate: new Date("2026-08-24T08:00:00.000Z"),
        amountCents: 45_000,
      },
    });

    await POST(await requestAt("2026-08-23T19:30"), params(rentalId));

    const { closedAtOf, pendingAfterClose } = await import("@/lib/payments/afterClose");
    const rental = await prisma.rental.findUniqueOrThrow({
      where: { id: rentalId },
      select: {
        events: { select: { type: true, createdAt: true } },
        charges: {
          select: { id: true, weekNumber: true, dueDate: true, status: true, keptAfterReturn: true },
        },
      },
    });
    const pending = pendingAfterClose(rental.charges, closedAtOf(rental.events));
    const week2 = rental.charges.find((c) => c.weekNumber === 2);
    expect(pending).toEqual([week2?.id]);
  });

  it("refuses a time in the future and leaves the rental open", async () => {
    const rentalId = await weeklyRental();
    const response = await POST(await requestAt("2099-01-01T10:00"), params(rentalId));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("endInFuture");
    expect(
      (await prisma.rental.findUniqueOrThrow({ where: { id: rentalId } })).status
    ).toBe("ACTIVE");
  });

  it("refuses a time before the handover", async () => {
    const rentalId = await weeklyRental();
    const response = await POST(await requestAt("2026-08-17T09:59"), params(rentalId));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("endBeforeStart");
  });

  it("refuses a time it cannot read", async () => {
    const rentalId = await weeklyRental();
    const response = await POST(await requestAt("23.08.2026 19:30"), params(rentalId));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("notADateTime");
  });
});

describe("closing a waiting return settles its declared balance", () => {
  it("frees the car of a return that was waiting", async () => {
    const rentalId = await returnedRentalOwing({});
    expect(await fleetSlugs()).not.toContain("prius-zh513925");

    const response = await POST(await request(), params(rentalId));
    expect(response.status).toBe(200);
    expect(await fleetSlugs()).toContain("prius-zh513925");
  });

  it("raises a charge for the outstanding amount", async () => {
    const rentalId = await returnedRentalOwing({
      dueAmountChf: 200,
      dueDate: "2026-09-30",
    });

    await POST(await request(), params(rentalId));

    const charges = await prisma.charge.findMany({ where: { rentalId } });
    const settlement = charges.find((charge) => charge.weekNumber === 0);
    expect(settlement).toBeDefined();
    expect(settlement?.amountCents).toBe(20_000);
    expect(settlement?.status).toBe("SCHEDULED");
    expect(settlement?.dueDate.toISOString().slice(0, 10)).toBe("2026-09-30");
  });

  it("raises nothing when the renter owed nothing", async () => {
    const rentalId = await returnedRentalOwing({});

    await POST(await request(), params(rentalId));

    const charges = await prisma.charge.findMany({ where: { rentalId } });
    expect(charges.some((charge) => charge.weekNumber === 0)).toBe(false);
  });

  it("does not raise a second charge if the close is retried", async () => {
    // weekNumber 0 is unique per rental, so a retry after a partial failure
    // cannot bill somebody twice for the same balance.
    const rentalId = await returnedRentalOwing({
      dueAmountChf: 150,
      dueDate: "2026-10-05",
    });

    await POST(await request(), params(rentalId));
    await POST(await request(), params(rentalId));

    const settlements = await prisma.charge.findMany({
      where: { rentalId, weekNumber: 0 },
    });
    expect(settlements).toHaveLength(1);
  });
});
