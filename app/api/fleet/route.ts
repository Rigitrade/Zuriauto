import { NextResponse } from "next/server";
import { publicCompany } from "@/lib/company/identity";
import { loadCompanyIdentity } from "@/lib/company/load";
import { prisma } from "@/lib/db";
import { formCompany, companyParam } from "@/lib/company/formCompany";
import { withCompanyParam } from "@/lib/company/companyLink";
import { BY_OFFICE_ORDER } from "@/lib/admin/carOrder";
import type { FleetVehicle } from "@/lib/rental/fleet";
import { lastReadingKm } from "@/lib/rental/mileage";

/**
 * The vehicles a picker may offer.
 *
 * Reads the table, so taking a car off the road is a status change rather than
 * a deploy, and a car added through /admin is offered without one either.
 *
 * Two scopes, because the pickup form and the return form are asking opposite
 * questions:
 *
 *   default        cars that are `available` — a customer must never be able
 *                  to sign a contract naming a car that is already out or in
 *                  the garage, so the others are omitted rather than shown
 *                  disabled.
 *
 *   scope=return   cars that are `rented`. The car being handed back is by
 *                  definition not available, so offering the available list on
 *                  the return form shows every car *except* the one the
 *                  customer is standing next to. `rented` covers every rental
 *                  a return can still be recorded against — ACTIVE,
 *                  EXTENSION_REQUESTED and RETURN_SUBMITTED all leave the car
 *                  rented, the last one deliberately, until the office
 *                  confirms.
 *
 * Neither scope offers a retired car, and both read the same table, so the two
 * pickers can never disagree about what the fleet is.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const scope = new URL(request.url).searchParams.get("scope");
  // Anything unrecognised falls back to the pickup list. A typo in a query
  // string must not widen what a customer may select.
  const status = scope === "return" ? "rented" : "available";

  // The site's company only: a partner company's cars are never offered
  // on ZURIAUTO's forms (multi-company phase A, 15.11.2026). A partner's own
  // pages name it, and are offered its cars only (phase C, 16.11.2026).
  const found = await formCompany(request);
  if (found.response) {
    return found.response.status === 404 ? found.response : NextResponse.json({ vehicles: [] });
  }
  const site = found.organisation;
  const named = companyParam(request);
  const cars = await prisma.car.findMany({
    where: { organisationId: site.id, status },
    // The office's order from the vehicles screen, so the pickup form lists
    // the cars as the office thinks of them (owner, 16.10.2026).
    orderBy: BY_OFFICE_ORDER,
    select: {
      slug: true,
      model: true,
      plate: true,
      vin: true,
      colour: true,
      photoUpdatedAt: true,
      currentMileageKm: true,
      mileageReadAt: true,
      // The last return of this car, whichever rental it closed.
      rentals: {
        where: { contracts: { some: { kind: "RETURN_ADDENDUM" } } },
        select: {
          contracts: {
            where: { kind: "RETURN_ADDENDUM" },
            select: { mileageKm: true, signedAt: true },
          },
        },
      },
    },
  });

  /**
   * The photograph as a URL the picker can put straight into an `<img>`.
   *
   * Built here rather than in the browser so that only cars which actually
   * have one carry the field: a picker that constructed the URL itself would
   * have to request every car's photo to discover that eight of them 404, and
   * a hover preview that flashes a broken image is worse than one that shows
   * the plate instead.
   *
   * The `v` query is the version stamp, which is what lets the photo endpoint
   * answer with a year-long immutable cache — see the note there. A replaced
   * photograph is a different URL, so nothing has to expire for the office to
   * see their change.
   */
  const vehicles: FleetVehicle[] = cars.map((car) => ({
    id: car.slug,
    model: car.model,
    plate: car.plate,
    vin: car.vin ?? undefined,
    // The colour, so the picker can show a swatch beside the car. "The white
    // one" is how the office and the customer at the kerb both refer to a
    // fleet of six identical Priuses; the plate is what the contract needs,
    // not what a person recognises.
    colour: car.colour ?? undefined,
    photoUrl: car.photoUpdatedAt
      ? withCompanyParam(`/api/cars/${encodeURIComponent(car.slug)}/photo/?v=${car.photoUpdatedAt.getTime()}`, named)
      : undefined,
    // The return form asks for a new reading, so only a pickup is given this.
    lastMileageKm:
      status === "available"
        ? lastReadingKm(car, car.rentals.flatMap((rental) => rental.contracts))
        : undefined,
  }));

  // The company these forms serve (multi-company phase B): its name heads
  // the PDFs the browser builds, and its payment links are the buttons.
  const company = publicCompany(await loadCompanyIdentity(prisma, site.id));

  return NextResponse.json({ vehicles, company });
}
