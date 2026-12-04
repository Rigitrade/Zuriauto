/**
 * What the dashboard's fines section reads.
 */

import type { FineStatus, PrismaClient } from "@/generated/prisma/client";
import { ownMailDomains } from "@/lib/company/identity";
import { loadCompanyIdentity } from "@/lib/company/load";
import { isPlaceholderEmail } from "@/lib/rental/placeholder";
import { driverNominationMail } from "./mail";
import { driverIsComplete, emailsOnLetter } from "./nomination";
import { legacyDriversNear } from "./legacy";
import { papersFor } from "./papers";
import { policeNameFrom } from "./policeName";
import { loadIntervals } from "./repo/possessionLoad";

export type FineTab = "review" | "open" | "named" | "paid" | "all";

const TAB_STATUSES: Record<FineTab, FineStatus[] | null> = {
  review: ["NEEDS_REVIEW", "PROOF_SUBMITTED"],
  open: ["NOTIFIED"],
  named: ["DRIVER_NAMED"],
  paid: ["PAID"],
  all: null,
};

export function asTab(value: string | null): FineTab {
  return value === "open" || value === "named" || value === "paid" || value === "all"
    ? value
    : "review";
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function listFines(
  client: PrismaClient,
  organisationId: string,
  tab: FineTab,
  now: Date
) {
  const statuses = TAB_STATUSES[tab];
  const fines = await client.fine.findMany({
    where: statuses ? { organisationId, status: { in: statuses } } : { organisationId },
    // Newest upload first: the letter just dropped in is the one the office
    // is looking for (04.12.2026). The page can sort by any column.
    orderBy: [{ createdAt: "desc" }],
    take: 500,
    select: {
      id: true,
      status: true,
      reviewReason: true,
      violationAt: true,
      violationTimeKnown: true,
      amountCents: true,
      issuerName: true,
      issuerKind: true,
      fineNumber: true,
      dueDate: true,
      reminderLevel: true,
      handlingFeeStatus: true,
      createdAt: true,
      legacyDriverName: true,
      legacySource: true,
      car: { select: { plate: true, model: true } },
      customer: { select: { firstName: true, lastName: true } },
    },
  });

  // Letters not yet attached to a fine: still being read, or failed. Also one
  // read but never attached — its run died between the two — which no list
  // showed, while the upload refused the scan as already there.
  const documents =
    tab === "review" || tab === "all"
      ? await client.fineDocument.findMany({
          where: {
            // The company's own letters only (multi-company phase A).
            organisationId,
            OR: [
              { status: { in: ["UPLOADED", "PROCESSING", "FAILED"] } },
              { status: "PROCESSED", fineId: null },
            ],
          },
          orderBy: { uploadedAt: "desc" },
          select: { id: true, status: true, attempts: true, error: true, uploadedAt: true, uploadedByName: true, claimedAt: true },
        })
      : [];

  // The figure that decides whether the AI fallback is worth paying for:
  // how many of the last month's letters went out with nobody looking.
  const created = await client.fineEvent.findMany({
    where: { type: "fine.created", createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } },
    select: { payload: true },
  });
  const auto = created.filter(
    (event) => (event.payload as { reviewReason?: string | null } | null)?.reviewReason == null
  ).length;

  return {
    fines: fines.map(({ car, customer, legacyDriverName, legacySource, ...fine }) => ({
      ...fine,
      plate: car?.plate ?? null,
      carModel: car?.model ?? null,
      // A fine from the old list names its driver as the list did.
      renterName: customer ? `${customer.firstName} ${customer.lastName}` : legacyDriverName,
      legacy: legacySource !== null,
    })),
    documents,
    stats: { last30: created.length, auto },
  };
}

/** Rentals of the car whose possession touches the week either side. */
const CANDIDATE_WINDOW_MS = 7 * DAY_MS;

/** How far either side the old fines list is searched for who drove the car. */
const LEGACY_WINDOW_MS = 60 * DAY_MS;

export async function fineDetail(client: PrismaClient, fineId: string) {
  const fine = await client.fine.findUnique({
    where: { id: fineId },
    include: {
      car: { select: { id: true, plate: true, model: true } },
      customer: {
        select: {
          firstName: true, lastName: true, email: true, phone: true,
          birthDate: true, street: true, postalCode: true, city: true, country: true,
        },
      },
      authority: { select: { name: true, email: true, confirmedAt: true } },
      documents: {
        orderBy: { uploadedAt: "asc" },
        select: {
          id: true, status: true, kind: true, language: true, reader: true, pages: true,
          uploadedAt: true, uploadedByName: true, extraction: true, error: true, attempts: true,
          ocrText: true,
        },
      },
      proofs: {
        orderBy: { submittedAt: "asc" },
        select: { id: true, verdict: true, submittedAt: true, paidOn: true, contentType: true, accepted: true },
      },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!fine) return null;

  let candidates: {
    rentalId: string;
    from: Date;
    to: Date | null;
    renterName: string;
    email: string;
    phone: string;
  }[] = [];
  if (fine.carId && fine.violationAt) {
    const at = fine.violationAt.getTime();
    const near = (await loadIntervals(client, fine.carId)).filter(
      (i) =>
        i.from.getTime() <= at + CANDIDATE_WINDOW_MS &&
        (i.to === null || i.to.getTime() >= at - CANDIDATE_WINDOW_MS)
    );
    const customers = await client.customer.findMany({
      where: { id: { in: near.map((i) => i.customerId) } },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true },
    });
    candidates = near.map((i) => {
      const c = customers.find((customer) => customer.id === i.customerId)!;
      return {
        rentalId: i.rentalId,
        from: i.from,
        to: i.to,
        renterName: `${c.firstName} ${c.lastName}`,
        email: c.email,
        phone: c.phone,
      };
    });
  }

  // With no renter found, what the office's old list says about who drove
  // this car around then: a lead to follow, never an assignment.
  const legacyDrivers =
    fine.carId && fine.violationAt && !fine.rentalId && fine.legacySource === null
      ? await legacyDriversNear(client, fine.carId, fine.violationAt, LEGACY_WINDOW_MS)
      : [];

  // The letters' text stays on the server: it is long, and the addresses on it
  // are all the screen needs.
  const documents = fine.documents.map((document) => {
    const shown: Partial<typeof document> = { ...document };
    delete shown.ocrText;
    return shown;
  });
  // Listed as they would go; whether each file is still in the store is only
  // learnt when sending, which records any that was not.
  const papers = await papersFor(client, fine.rentalId);
  const company = await loadCompanyIdentity(client, fine.organisationId);
  const nomination = {
    authority: fine.authority,
    // The force as its letter names it; the authority's own name is the
    // account the QR bill pays, often the town's cashier.
    policeName:
      fine.documents.map((document) => policeNameFrom(document.ocrText)).find((name) => name !== null) ?? null,
    emailsOnLetter: [
      ...new Set(
        fine.documents.flatMap((document) => emailsOnLetter(document.ocrText ?? "", ownMailDomains(company)))
      ),
    ],
    namedAt: fine.driverNamedAt,
    namedTo: fine.driverNamedTo,
    // Exactly what the authority would receive, so the office reads it before
    // pressing the button rather than after.
    preview:
      fine.customer && fine.car && fine.violationAt && fine.fineNumber && driverIsComplete(fine.customer)
        ? driverNominationMail({
            company,
            fineNumber: fine.fineNumber.trim(),
            plate: fine.car.plate,
            violationAt: fine.violationAt,
            timeKnown: fine.violationTimeKnown,
            papers: papers.map((paper) => paper.line),
            driver: {
              ...fine.customer,
              birthDate: fine.customer.birthDate,
              email: isPlaceholderEmail(fine.customer.email) ? null : fine.customer.email,
            },
          })
        : null,
  };

  return {
    fine: { ...fine, documents: undefined },
    documents,
    proofs: fine.proofs,
    events: fine.events,
    candidates,
    legacyDrivers,
    nomination,
  };
}

/**
 * What the bell counts: fines the system would not send, letters it could
 * not read after every attempt, proofs to check, and sent fines past their
 * deadline with no word from the renter.
 */
export async function fineAttentionCounts(client: PrismaClient, organisationId: string, now: Date) {
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(now)}T00:00:00Z`);
  const [review, failedLetters, proof, overdue] = await Promise.all([
    client.fine.count({ where: { organisationId, status: "NEEDS_REVIEW" } }),
    // 3 is MAX_ATTEMPTS in process.ts, not imported: that module pulls in the
    // reader, and the overview endpoint has no business loading Tesseract.
    client.fineDocument.count({ where: { organisationId, status: "FAILED", attempts: { gte: 3 } } }),
    client.fine.count({ where: { organisationId, status: "PROOF_SUBMITTED" } }),
    client.fine.count({ where: { organisationId, status: "NOTIFIED", dueDate: { lt: today } } }),
  ]);
  return { review: review + failedLetters, proof, overdue };
}
