import { describe, expect, it } from "vitest";
import { GET as fleetGet } from "@/app/api/fleet/route";
import { prisma } from "@/lib/db";
import { generateWeeklyCharges } from "@/lib/rental/passes";
import { runningWeeksPass, weeklyChargePass } from "@/lib/rental/scheduler";
import { persistPickup, type PickupUpload } from "@/lib/rental/persistPickup";
import { persistReturn, type ReturnUpload } from "@/lib/rental/persistReturn";
import type { ContractDetails } from "@/lib/rental/schema";
import type { ReturnDetails } from "@/lib/rental/returnSchema";
import { createMemoryStore, type MemoryStore } from "@/lib/storage";
import { ensureOrganisation, seedFleet } from "@/prisma/seed";

const VEHICLE = "prius-zh513925";

const pickupDetails: ContractDetails = {
  vehicleId: VEHICLE,
  mileageKm: 120_000,
  fuelLevel: "3/4",
  existingDamage: "Kratzer hinten links",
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
  mobile: "+41791234567",
  email: "Anna@Example.CH",
  gtcAccepted: true,
  gtcVersion: "2026-07-31",
  gtcLanguage: "de",
  acceptedAt: "2026-08-17T08:00:00.000Z",
  truthfulInfoConfirmedAt: "2026-08-17T08:00:10.000Z",
  deceptionNoticeConfirmedAt: "2026-08-17T08:00:20.000Z",
  place: "Zurich",
};

const pickupUploads: PickupUpload[] = [
  { kind: "PORTRAIT", body: new Uint8Array([1]), contentType: "image/jpeg" },
  { kind: "ID_FRONT", body: new Uint8Array([2]), contentType: "image/jpeg" },
  { kind: "ID_BACK", body: new Uint8Array([3]), contentType: "image/jpeg" },
  { kind: "LICENCE_FRONT", body: new Uint8Array([4]), contentType: "image/jpeg" },
  { kind: "LICENCE_BACK", body: new Uint8Array([5]), contentType: "image/jpeg" },
  { kind: "SIGNATURE", body: new Uint8Array([6]), contentType: "image/png" },
];

const returnDetails: ReturnDetails = {
  vehicleId: VEHICLE,
  mileageKm: 121_450,
  papersInside: "yes",
  keyReturned: "yes",
  boltRemoved: "yes",
  fuelLevel: "1/2",
  cleanliness: "clean",
  damages: "Keine neuen Schäden",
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

const returnUploads: ReturnUpload[] = [
  { kind: "SIGNATURE", body: new Uint8Array([10]), contentType: "image/png" },
];

const returnPdf = { body: new Uint8Array([11, 12, 13]) };

async function ready(): Promise<{ organisationId: string; store: MemoryStore }> {
  const org = await ensureOrganisation(prisma);
  await seedFleet(prisma, org.id);
  return { organisationId: org.id, store: createMemoryStore() };
}

/** A rental out on the road, as a return needs to find. */
async function rentalOut(organisationId: string, store: MemoryStore, now?: Date) {
  return persistPickup({
    organisationId,
    details: pickupDetails,
    vehicleSlug: VEHICLE,
    uploads: pickupUploads,
    pdf: { body: new Uint8Array([7, 8, 9]) },
    store,
    now,
  });
}

function submitReturn(
  organisationId: string,
  store: MemoryStore,
  overrides: Partial<ReturnDetails> = {},
  returnNumber = "ZR-20260914-513925-A1B2",
  now?: Date
) {
  return persistReturn({
    organisationId,
    details: { ...returnDetails, ...overrides },
    vehicleSlug: VEHICLE,
    returnNumber,
    uploads: returnUploads,
    pdf: returnPdf,
    store,
    now,
  });
}

/** The public picker's default scope: available cars only. */
async function pickerSlugs(): Promise<string[]> {
  const body = await (
    await fleetGet(new Request("https://zuriauto.ch/api/fleet/"))
  ).json();
  return body.vehicles.map((v: { id: string }) => v.id);
}

describe("the return protocol reaches columns, not only the PDF", () => {
  it("records every answer the renter gave", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);
    await submitReturn(organisationId, store, {
        cleanliness: "needsWash",
        papersInside: "no",
        keyReturned: "yes",
        // Still on the renter's Bolt account: the office has to know.
        boltRemoved: "no",
        tickets: "yes",
        ticketsNote: "Parkbusse Zürich, 40 CHF",
        fullyPaid: "no",
        paymentMethods: ["twint", "cash"],
        paidAmountChf: 300,
        paidOn: "2026-09-14",
        hasDuePayment: "yes",
        dueAmountChf: 200,
        dueDate: "2026-09-30",
        dueMethod: "bank",
      depositBack: "no",
    });

    const addendum = await prisma.contract.findFirstOrThrow({
      where: { kind: "RETURN_ADDENDUM" },
    });

    expect(addendum.cleanliness).toBe("needsWash");
    expect(addendum.papersInside).toBe(false);
    expect(addendum.keyReturned).toBe(true);
    expect(addendum.boltRemoved).toBe(false);
    expect(addendum.tickets).toBe(true);
    expect(addendum.ticketsNote).toBe("Parkbusse Zürich, 40 CHF");
    expect(addendum.fullyPaid).toBe(false);
    expect(addendum.paymentMethods).toEqual(["twint", "cash"]);
    // Francs in, cents stored — the same convention as Charge.amountCents.
    expect(addendum.paidAmountCents).toBe(30_000);
    expect(addendum.dueAmountCents).toBe(20_000);
    expect(addendum.dueMethod).toBe("bank");
    expect(addendum.hasDuePayment).toBe(true);
    expect(addendum.depositBack).toBe(false);
    expect(addendum.dueDate?.toISOString().slice(0, 10)).toBe("2026-09-30");
  });

  it("stores no Bolt answer for a return it was not asked on, rather than a no", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);
    // A daily rental's form does not ask (lib/rental/bolt.ts), so sends none.
    await submitReturn(organisationId, store, { boltRemoved: undefined });

    const addendum = await prisma.contract.findFirstOrThrow({
      where: { kind: "RETURN_ADDENDUM" },
    });
    expect(addendum.boltRemoved).toBeNull();
  });

  it("leaves the pickup contract's return columns null", async () => {
    // A pickup has no opinion about whether the key came back. `false` would
    // claim it did not, which is why these are nullable rather than defaulted.
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const contract = await prisma.contract.findFirstOrThrow({
      where: { kind: "PICKUP" },
    });
    expect(contract.cleanliness).toBeNull();
    expect(contract.keyReturned).toBeNull();
    expect(contract.boltRemoved).toBeNull();
    expect(contract.depositBack).toBeNull();
    expect(contract.paymentMethods).toEqual([]);
  });
});

describe("persistReturn", () => {
  it("writes a return addendum against the rental the car is out on", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store);

    expect(result.recorded).toBe(true);
    if (!result.recorded) return;
    expect(result.rentalId).toBe(pickup.rentalId);

    const contract = await prisma.contract.findUniqueOrThrow({
      where: { id: result.contractId },
    });
    expect(contract.kind).toBe("RETURN_ADDENDUM");
    expect(contract.rentalId).toBe(pickup.rentalId);
    expect(contract.contractNumber).toBe("ZR-20260914-513925-A1B2");
    expect(contract.mileageKm).toBe(121_450);
    expect(contract.fuelLevel).toBe("half");
    expect(contract.damageNotes).toBe("Keine neuen Schäden");
    expect(contract.pdfKey).toBeTruthy();
  });

  it("closes the rental, with no approval waiting", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);

    await submitReturn(organisationId, store);

    const rental = await prisma.rental.findUniqueOrThrow({
      where: { id: pickup.rentalId },
    });
    expect(rental.status).toBe("COMPLETED");

    // Told apart from the office's own close by its event.
    const types = (
      await prisma.rentalEvent.findMany({ where: { rentalId: pickup.rentalId } })
    ).map((event) => event.type);
    expect(types).toContain("rental.closed.return");
    expect(types).not.toContain("rental.closed.manual");
  });

  it("frees the car, so the next customer can pick it", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);
    expect(await pickerSlugs()).not.toContain(VEHICLE);

    await submitReturn(organisationId, store);

    const car = await prisma.car.findFirstOrThrow({
      where: { organisationId, slug: VEHICLE },
    });
    expect(car.status).toBe("available");
    expect(await pickerSlugs()).toContain(VEHICLE);
  });

  it("raises the balance the renter declared as a charge", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store, {
      fullyPaid: "no",
      hasDuePayment: "yes",
      dueAmountChf: 200,
      dueDate: "2026-09-30",
      dueMethod: "bank",
    });
    if (!result.recorded) throw new Error("expected a recorded return");
    expect(result.settlementCents).toBe(20_000);

    const settlements = await prisma.charge.findMany({
      where: { rentalId: pickup.rentalId, weekNumber: 0 },
    });
    expect(settlements).toHaveLength(1);
    expect(settlements[0].amountCents).toBe(20_000);
    expect(settlements[0].status).toBe("SCHEDULED");
    expect(settlements[0].dueDate.toISOString().slice(0, 10)).toBe("2026-09-30");
  });

  it("raises no charge when the renter owed nothing", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store);
    if (!result.recorded) throw new Error("expected a recorded return");
    expect(result.settlementCents).toBeNull();

    expect(
      await prisma.charge.count({ where: { rentalId: pickup.rentalId, weekNumber: 0 } })
    ).toBe(0);
  });

  it("closes the rental once when two returns race", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);

    // Both read an open rental before either writes: the double tap on a slow
    // connection. Only one may close it, and the other must leave nothing.
    const results = await Promise.all([
      submitReturn(organisationId, store, { hasDuePayment: "yes", dueAmountChf: 100 }, "ZR-20260914-513925-AAAA"),
      submitReturn(organisationId, store, { hasDuePayment: "yes", dueAmountChf: 100 }, "ZR-20260914-513925-BBBB"),
    ]);

    expect(results.filter((result) => result.recorded)).toHaveLength(1);
    expect(results.filter((result) => !result.recorded)).toEqual([
      { recorded: false, reason: "already-returned" },
    ]);
    expect(await prisma.contract.count({ where: { kind: "RETURN_ADDENDUM" } })).toBe(1);
    expect(
      await prisma.rentalEvent.count({
        where: { rentalId: pickup.rentalId, type: "rental.closed.return" },
      })
    ).toBe(1);
    expect(
      await prisma.charge.count({ where: { rentalId: pickup.rentalId, weekNumber: 0 } })
    ).toBe(1);
  });

  it("reports no-open-rental when the newest rental was closed by hand", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);
    // The office's close without a return form, as the admin endpoint does.
    await prisma.$transaction([
      prisma.rental.update({ where: { id: pickup.rentalId }, data: { status: "COMPLETED" } }),
      prisma.car.updateMany({ where: { organisationId, slug: VEHICLE }, data: { status: "available" } }),
    ]);

    const result = await submitReturn(organisationId, store);
    expect(result).toEqual({ recorded: false, reason: "no-open-rental" });
  });

  it("stores the signature and the return PDF under one prefix", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store);
    if (!result.recorded) throw new Error("expected a recorded return");

    const assets = await prisma.asset.findMany({
      where: { contractId: result.contractId },
    });
    expect(assets).toHaveLength(1);
    expect(assets[0].kind).toBe("SIGNATURE");
    expect(store.objects.has(assets[0].storageKey)).toBe(true);

    const contract = await prisma.contract.findUniqueOrThrow({
      where: { id: result.contractId },
    });
    expect(store.objects.has(contract.pdfKey!)).toBe(true);
    // One submission, one prefix — so an aborted return is sweepable.
    const prefix = assets[0].storageKey.split("/").slice(0, 2).join("/");
    expect(contract.pdfKey!.startsWith(prefix)).toBe(true);
  });

  it("computes the distance driven against the pickup baseline", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store);
    if (!result.recorded) throw new Error("expected a recorded return");

    expect(result.distanceKm).toBe(1_450);
    expect(result.mileageBelowPickup).toBe(false);

    const event = await prisma.rentalEvent.findFirstOrThrow({
      where: { rentalId: result.rentalId, type: "return.recorded" },
    });
    const payload = event.payload as Record<string, unknown>;
    expect(payload.pickupMileageKm).toBe(120_000);
    expect(payload.distanceKm).toBe(1_450);
  });

  it("flags a reading below the pickup baseline rather than refusing it", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store, {
      mileageKm: 119_000,
    });

    // Recorded anyway: the document is already signed and in the renter's hands.
    expect(result.recorded).toBe(true);
    if (!result.recorded) return;
    expect(result.distanceKm).toBe(-1_000);
    expect(result.mileageBelowPickup).toBe(true);
  });

  it("records the condition answers the contract has no column for", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store, {
      cleanliness: "needsWash",
      tickets: "yes",
      ticketsNote: "Parkbusse Zürich",
      hasDuePayment: "yes",
      dueAmountChf: 120,
      dueDate: "2026-09-30",
      dueMethod: "bank",
      depositBack: "no",
    });
    if (!result.recorded) throw new Error("expected a recorded return");

    const event = await prisma.rentalEvent.findFirstOrThrow({
      where: { rentalId: result.rentalId, type: "return.recorded" },
    });
    const payload = event.payload as Record<string, unknown>;
    expect(payload.cleanliness).toBe("needsWash");
    expect(payload.tickets).toBe("yes");
    expect(payload.ticketsNote).toBe("Parkbusse Zürich");
    expect(payload.dueAmountChf).toBe(120);
    expect(payload.dueMethod).toBe("bank");
    expect(payload.depositBack).toBe("no");
  });

  it("compares the submitted email without selecting the rental by it", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    // A renter who typed a different address is still returning this car.
    const result = await submitReturn(organisationId, store, {
      email: "anna.meier@work.example",
    });

    expect(result.recorded).toBe(true);
    if (!result.recorded) return;
    expect(result.emailMatchesCustomer).toBe(false);
  });

  it("matches the email case-insensitively", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const result = await submitReturn(organisationId, store, {
      email: "ANNA@example.CH",
    });
    if (!result.recorded) throw new Error("expected a recorded return");
    expect(result.emailMatchesCustomer).toBe(true);
  });

  it("reports no-open-rental for a car that is not out", async () => {
    const { organisationId, store } = await ready();

    const result = await submitReturn(organisationId, store);

    expect(result).toEqual({ recorded: false, reason: "no-open-rental" });
  });

  it("reports no-open-rental for a plate the database does not know", async () => {
    const { organisationId, store } = await ready();

    const result = await persistReturn({
      organisationId,
      details: returnDetails,
      vehicleSlug: "does-not-exist",
      returnNumber: "ZR-20260914-000000-ZZZZ",
      uploads: returnUploads,
      pdf: returnPdf,
      store,
    });

    expect(result).toEqual({ recorded: false, reason: "no-open-rental" });
  });

  it("refuses a second return for the same rental", async () => {
    const { organisationId, store } = await ready();
    await rentalOut(organisationId, store);

    const first = await submitReturn(organisationId, store);
    expect(first.recorded).toBe(true);

    const second = await submitReturn(
      organisationId,
      store,
      {},
      "ZR-20260914-513925-C3D4"
    );
    expect(second).toEqual({ recorded: false, reason: "already-returned" });

    const addenda = await prisma.contract.count({
      where: { kind: "RETURN_ADDENDUM" },
    });
    expect(addenda).toBe(1);
  });

  it("stores a discriminated number rather than losing a return to a collision", async () => {
    const { organisationId, store } = await ready();

    // Two cars out, so two returns can legitimately be recorded — and then made
    // to collide by handing both the same number.
    await rentalOut(organisationId, store);
    await persistPickup({
      organisationId,
      details: {
        ...pickupDetails,
        vehicleId: "prius-zh401859",
        email: "bea@example.ch",
      },
      vehicleSlug: "prius-zh401859",
      uploads: pickupUploads,
      pdf: { body: new Uint8Array([7]) },
      store,
    });

    const taken = "ZR-20260914-513925-A1B2";
    await submitReturn(organisationId, store, {}, taken);

    const second = await persistReturn({
      organisationId,
      details: { ...returnDetails, vehicleId: "prius-zh401859" },
      vehicleSlug: "prius-zh401859",
      returnNumber: taken,
      uploads: returnUploads,
      pdf: returnPdf,
      store,
    });

    expect(second.recorded).toBe(true);
    if (!second.recorded) return;
    expect(second.contractNumber).toBe(`${taken}-2`);
  });

});

describe("a submitted return and the money still owed", () => {
  it("keeps chasing a weekly charge after the renter has returned the car", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);
    await submitReturn(organisationId, store);

    // Week 1 was driven, and is chased although the return closed the rental.
    const charge = await prisma.charge.findFirstOrThrow({
      where: { rentalId: pickup.rentalId, weekNumber: 1 },
    });

    const issued = await weeklyChargePass({
      client: prisma,
      now: new Date(charge.dueDate.getTime() + 60_000),
      baseUrl: "https://example.test",
      // No SMTP config: the pass claims and marks, and skips the send.
      mail: null,
    });

    // The car being back does not make the week already driven unpayable.
    expect(issued).toBeGreaterThan(0);
    const after = await prisma.charge.findUniqueOrThrow({
      where: { id: charge.id },
    });
    expect(after.status).toBe("REQUESTED");
  });

  it("writes no week of a running weekly rental after the car came back", async () => {
    const { organisationId, store } = await ready();
    // Weekly from 17.08 until the car comes back, on 26.08, during week 2 —
    // with no number of weeks and no end, as the form recorded weekly rentals
    // on 16.10.2026.
    const pickup = await rentalOut(
      organisationId,
      store,
      new Date("2026-08-17T08:00:00.000Z")
    );
    await prisma.rental.update({
      where: { id: pickup.rentalId },
      data: { totalWeeks: null, endAt: null },
    });
    const deps = (now: string) => ({
      client: prisma,
      now: new Date(now),
      baseUrl: "https://example.test",
      mail: null,
    });
    await runningWeeksPass(deps("2026-08-24T06:00:00.000Z"));
    await submitReturn(
      organisationId,
      store,
      {},
      "ZR-20260826-513925-A1B2",
      new Date("2026-08-26T10:00:00.000Z")
    );

    // The daily run, on days weeks 3 and 4 would have begun.
    for (const now of ["2026-08-31T06:00:00.000Z", "2026-09-10T10:00:00.000Z"]) {
      await runningWeeksPass(deps(now));
      await weeklyChargePass(deps(now));
    }

    const charges = await prisma.charge.findMany({
      where: { rentalId: pickup.rentalId, weekNumber: { gt: 0 } },
      orderBy: { weekNumber: "asc" },
    });
    expect(charges.map((charge) => [charge.weekNumber, charge.status])).toEqual([
      [1, "REQUESTED"],
      [2, "REQUESTED"],
    ]);
  });

  it("does not request a week that had not started when the car came back", async () => {
    const { organisationId, store } = await ready();
    // Signed before 16.10.2026 for four weeks, every week written at the
    // pickup: due 17.08, 24.08, 31.08 and 07.09 — returned on 26.08, during
    // week 2.
    const startAt = new Date("2026-08-17T08:00:00.000Z");
    const pickup = await rentalOut(organisationId, store, startAt);
    await prisma.rental.update({
      where: { id: pickup.rentalId },
      data: { totalWeeks: 4, endAt: new Date("2026-09-14T08:00:00.000Z") },
    });
    await prisma.charge.createMany({
      data: generateWeeklyCharges({
        startAt,
        fromWeek: 2,
        weeks: 3,
        amountCents: 45_000,
      }).map((charge) => ({
        organisationId,
        rentalId: pickup.rentalId,
        weekNumber: charge.weekNumber,
        dueDate: charge.dueDate,
        amountCents: charge.amountCents,
        currency: "chf",
      })),
    });
    await submitReturn(
      organisationId,
      store,
      {},
      "ZR-20260826-513925-A1B2",
      new Date("2026-08-26T10:00:00.000Z")
    );

    await weeklyChargePass({
      client: prisma,
      now: new Date("2026-09-10T10:00:00.000Z"),
      baseUrl: "https://example.test",
      mail: null,
    });

    const charges = await prisma.charge.findMany({
      where: { rentalId: pickup.rentalId, weekNumber: { gt: 0 } },
      orderBy: { weekNumber: "asc" },
    });
    expect(charges.map((charge) => [charge.weekNumber, charge.status])).toEqual([
      [1, "REQUESTED"],
      [2, "REQUESTED"],
      [3, "SCHEDULED"],
      [4, "SCHEDULED"],
    ]);
  });

  it("chases the balance the renter declared, after the return", async () => {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store);
    await submitReturn(
      organisationId,
      store,
      { hasDuePayment: "yes", dueAmountChf: 200, dueDate: "2026-09-30" },
      "ZR-20260826-513925-C3D4",
      new Date("2026-08-26T10:00:00.000Z")
    );

    await weeklyChargePass({
      client: prisma,
      now: new Date("2026-09-30T12:00:00.000Z"),
      baseUrl: "https://example.test",
      mail: null,
    });

    const settlement = await prisma.charge.findFirstOrThrow({
      where: { rentalId: pickup.rentalId, weekNumber: 0 },
    });
    expect(settlement.status).toBe("REQUESTED");
  });
});

describe("the return time and the notes (owner, 28.12.2026)", () => {
  const PICKUP_AT = new Date("2026-08-17T08:00:00.000Z");
  const SUBMITTED = new Date("2026-08-24T09:00:00.000Z");

  async function returned(overrides: Partial<ReturnDetails>) {
    const { organisationId, store } = await ready();
    const pickup = await rentalOut(organisationId, store, PICKUP_AT);
    const result = await submitReturn(organisationId, store, overrides, undefined, SUBMITTED);
    if (!result.recorded) throw new Error("expected a recorded return");
    const events = await prisma.rentalEvent.findMany({ where: { rentalId: pickup.rentalId } });
    return {
      result,
      close: events.find((event) => event.type === "rental.closed.return")!,
      recorded: events.find((event) => event.type === "return.recorded")!,
      contract: await prisma.contract.findUniqueOrThrow({ where: { id: result.contractId } }),
    };
  }

  it("ends the rental at the time typed, and keeps when it was submitted", async () => {
    // 19:45 in Zurich is 17:45 UTC in August.
    const { result, close, contract } = await returned({ returnedAt: "2026-08-23T19:45" });
    expect(result.returnedAt?.toISOString()).toBe("2026-08-23T17:45:00.000Z");
    expect(result.returnTimeRefused).toBe(false);
    expect(close.createdAt.toISOString()).toBe("2026-08-23T17:45:00.000Z");
    expect(close.payload).toMatchObject({ recordedAt: SUBMITTED.toISOString() });
    // The signature is as old as the signature.
    expect(contract.signedAt).toEqual(SUBMITTED);
  });

  it("ends it at the submit when nobody changed the time", async () => {
    const { result, close } = await returned({});
    expect(result.returnedAt).toBeNull();
    expect(result.returnTimeRefused).toBe(false);
    expect(close.createdAt).toEqual(SUBMITTED);
    expect(close.payload).not.toHaveProperty("recordedAt");
  });

  it.each(["2026-08-16T10:00", "2026-08-25T10:00"])(
    "still records a return with the impossible time %s, at the submit, and says so",
    async (returnedAt) => {
      const { result, close } = await returned({ returnedAt });
      expect(result.returnTimeRefused).toBe(true);
      expect(result.returnedAt).toBeNull();
      expect(close.createdAt).toEqual(SUBMITTED);
    }
  );

  it("keeps the notes", async () => {
    const { recorded } = await returned({ notes: "Ladekabel liegt im Kofferraum" });
    expect(recorded.payload).toMatchObject({ notes: "Ladekabel liegt im Kofferraum" });
  });

  it("offers the next pickup the reading of this return", async () => {
    await returned({ mileageKm: 121_450 });
    const body = await (await fleetGet(new Request("https://zuriauto.ch/api/fleet/"))).json();
    const car = body.vehicles.find((v: { id: string }) => v.id === VEHICLE);
    expect(car.lastMileageKm).toBe(121_450);
  });
});
