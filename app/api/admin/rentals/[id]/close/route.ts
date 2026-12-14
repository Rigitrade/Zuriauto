import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { inCompany, notFound } from "@/lib/admin/scope";
import { closeRental, RentalAlreadyClosed } from "@/lib/rental/closeRental";
import { resolveCloseTime } from "@/lib/admin/closeTime";

/**
 * Marking a rental finished and returning its car to the fleet.
 *
 * An administrative override, and labelled as one. This is NOT the return
 * protocol: the return wizard records mileage, fuel level, damage and a
 * signature, produces a document, and since 2026-09-30 closes the rental by
 * itself. This is for a car that came back without one — and for returns
 * submitted before that change, which are still waiting here.
 *
 * The body may carry `endedAt`, the Zurich time the car actually came back
 * (`YYYY-MM-DDTHH:mm`), for a car closed a day late (owner, 14.12.2026). The
 * rental then ends at that moment, so the weeks owed are counted to it. No
 * body, or an empty one, closes now.
 *
 * Both rows move in one transaction. Half of this — a completed rental whose
 * car is still `rented`, or a freed car whose rental is still active — is worse
 * than neither, because the second is the state that lets the picker offer a
 * car somebody is driving.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  }

  if (!(await inCompany.rental(prisma, user.organisationId, (await params).id))) {
    return notFound();
  }

  const { id } = await params;

  const rental = await prisma.rental.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      startAt: true,
      carId: true,
      organisationId: true,
      // The return protocol's settlement, if the renter submitted one.
      contracts: {
        where: { kind: "RETURN_ADDENDUM" },
        orderBy: { signedAt: "desc" },
        take: 1,
        select: { hasDuePayment: true, dueAmountCents: true, dueDate: true },
      },
    },
  });
  if (!rental) {
    return NextResponse.json({ code: "not-found" }, { status: 404 });
  }
  if (rental.status === "COMPLETED" || rental.status === "CANCELLED") {
    // Idempotency by refusal rather than by silence: a second click should say
    // so, not report success for work it did not do.
    return NextResponse.json(
      { code: "already-closed", status: rental.status },
      { status: 409 }
    );
  }

  // An unreadable body is treated as no body: the close without a time is
  // the one every older client sends.
  const body: { endedAt?: unknown } = await request.json().catch(() => ({}));
  const clickedAt = new Date();
  const endedAt = resolveCloseTime(body?.endedAt, rental.startAt, clickedAt);
  if (!endedAt.ok) {
    return NextResponse.json({ code: endedAt.code }, { status: 400 });
  }
  const backdated = endedAt.at.getTime() < clickedAt.getTime();

  // A return submitted before returns closed their own rentals is still
  // waiting here, and its declared balance is raised on this close. See
  // lib/rental/closeRental.ts.
  const settlement = rental.contracts[0];

  try {
    await prisma.$transaction((tx) =>
      closeRental(tx, {
        organisationId: rental.organisationId,
        rentalId: rental.id,
        carId: rental.carId,
        fromStatuses: ["ACTIVE", "EXTENSION_REQUESTED", "RETURN_SUBMITTED"],
        settlement:
          settlement?.hasDuePayment && settlement.dueAmountCents
            ? { amountCents: settlement.dueAmountCents, dueDate: settlement.dueDate }
            : null,
        event: {
          // `manual` on purpose: a later reconciliation has to be able to tell
          // an override from a rental closed by the return flow.
          type: "rental.closed.manual",
          // A back-dated close keeps the real moment of the click beside the
          // time it was dated to, so the history can say both.
          payload: {
            closedBy: user.username,
            closedByName: user.displayName,
            ...(backdated ? { recordedAt: clickedAt.toISOString() } : {}),
          },
        },
        now: endedAt.at,
      })
    );
  } catch (error) {
    // Closed between the read above and this write — by a second click, or by
    // the renter's return landing in the same moment.
    if (error instanceof RentalAlreadyClosed) {
      return NextResponse.json({ code: "already-closed" }, { status: 409 });
    }
    throw error;
  }

  return NextResponse.json({ ok: true, rentalId: rental.id });
}
