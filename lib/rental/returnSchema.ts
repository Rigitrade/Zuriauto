/**
 * Validation for the vehicle return form.
 *
 * Same double duty as `schema.ts`: the browser runs it before the PDF is
 * built, the route handler runs it again before anything is emailed, so a
 * crafted request cannot skip checks the form enforces.
 */

import { z } from "zod";
import { FUEL_LEVELS } from "./fleet";
import { MILEAGE_MAX_KM } from "./mileage";

/**
 * How the customer settled the rental. Checkboxes on the form, since a rental
 * can legitimately be paid part in cash and part by card.
 */
export const PAYMENT_METHODS = ["cash", "twint", "card", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Radio answers are carried as "yes"/"no" rather than booleans so an
 * unanswered question is distinguishable from an answered "no" — the form
 * must not default any of these on a signed document.
 */
const yesNo = z.enum(["yes", "no"], { message: "required" });

const required = (message: string) => z.string().trim().min(1, message);

/**
 * Today as YYYY-MM-DD in local time, for comparing against the form's date
 * inputs — which are local calendar dates, not instants. Comparing the
 * strings directly is safe: ISO dates sort chronologically.
 *
 * Local rather than UTC on purpose. In Zurich a date picked late in the
 * evening is already tomorrow in UTC, which would reject a payment dated
 * today as being in the future.
 */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const returnDetailsSchema = z
  .object({
    vehicleId: required("vehicle"),
    mileageKm: z
      .number({ message: "mileage" })
      .int("mileage")
      .min(0, "mileage")
      .max(MILEAGE_MAX_KM, "mileage"),
    /**
     * Mileage at handover, as on the paper protocol, so the document shows
     * the distance driven. Optional until Phase 2 can read it from the
     * pickup contract in the database; the office can cross-check meanwhile.
     */
    mileagePickupKm: z
      .number({ message: "mileage" })
      .int("mileage")
      .min(0, "mileage")
      .max(MILEAGE_MAX_KM, "mileage")
      .optional(),
    papersInside: yesNo,
    keyReturned: yesNo,
    /**
     * Whether the renter took the car off their Bolt account (owner,
     * 18.10.2026). Asked only where lib/rental/bolt.ts says so, so absent on
     * the returns of daily rentals.
     */
    boltRemoved: yesNo.optional(),
    fuelLevel: z.enum(FUEL_LEVELS),
    cleanliness: z.enum(["clean", "needsWash"], { message: "required" }),
    damages: z.string().trim().max(2000).default(""),

    tickets: yesNo,
    ticketsNote: z.string().trim().max(1000).default(""),

    fullyPaid: yesNo,
    paymentMethods: z.array(z.enum(PAYMENT_METHODS)).max(4).default([]),
    /**
     * The settled amount in francs and when it was paid — the Abrechnung row
     * of the paper protocol. Optional: the customer may not have the figure
     * to hand, and the office holds the invoice either way.
     */
    paidAmountChf: z
      .number({ message: "amount" })
      .min(0, "amount")
      .max(1_000_000, "amount")
      .optional(),
    paidOn: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "dueDate")
      .default(""),
    hasDuePayment: yesNo,
    /** The open amount in francs, again as on the paper protocol. */
    dueAmountChf: z
      .number({ message: "amount" })
      .min(0, "amount")
      .max(1_000_000, "amount")
      .optional(),
    /** ISO date the outstanding amount will be paid on. */
    dueDate: z.string().trim().default(""),
    dueMethod: z.enum(PAYMENT_METHODS).optional(),

    depositBack: yesNo,

    lastName: required("required").max(100),
    firstName: required("required").max(100),
    email: z.email("email").max(200),
    place: z.string().trim().max(100).default(""),
    /**
     * When the car came back, as a Zurich wall clock (`YYYY-MM-DDTHH:mm`),
     * when somebody changed it from the moment of submitting (owner,
     * 28.12.2026). Only the shape is checked here: whether the time is
     * possible depends on the rental, and `persistReturn` decides that
     * without losing the return over it.
     */
    returnedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "returnTime")
      .optional(),
    /** Free text at the end of the form (owner, 28.12.2026). */
    notes: z.string().trim().max(2000).optional(),
  })
  .superRefine((value, context) => {
    /**
     * A car cannot come back with fewer kilometres than it left with, so a
     * lower reading is a typo — and it would otherwise be printed on a signed
     * document showing the vehicle driving backwards.
     *
     * Only checked when the handover figure is present, which today means the
     * customer typed it. Equal readings are allowed on purpose: a car booked
     * and never driven is unusual but real, and the identical figures are
     * visible to whoever reads the protocol.
     */
    if (
      value.mileagePickupKm !== undefined &&
      value.mileageKm < value.mileagePickupKm
    ) {
      context.addIssue({
        code: "custom",
        path: ["mileageKm"],
        message: "mileageBelowPickup",
      });
    }

    // Dates that contradict their own tense are typos, most often in the year.
    if (value.paidOn && value.paidOn > todayIso()) {
      context.addIssue({
        code: "custom",
        path: ["paidOn"],
        message: "dateNotFuture",
      });
    }

    // A "paid in full" without a method says nothing the office can act on.
    if (value.fullyPaid === "yes" && value.paymentMethods.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["paymentMethods"],
        message: "paymentMethod",
      });
    }

    if (value.hasDuePayment === "yes") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value.dueDate)) {
        context.addIssue({
          code: "custom",
          path: ["dueDate"],
          message: "dueDate",
        });
      } else if (value.dueDate < todayIso()) {
        // "Will be paid on" a date already past says nothing the office can
        // chase. Today is allowed: paying on the way out is normal.
        context.addIssue({
          code: "custom",
          path: ["dueDate"],
          message: "dateNotPast",
        });
      }
      if (!value.dueMethod) {
        context.addIssue({
          code: "custom",
          path: ["dueMethod"],
          message: "required",
        });
      }
    }
  });

export type ReturnDetails = z.infer<typeof returnDetailsSchema>;

/**
 * What the return route receives alongside the PDF, mirroring
 * `contractMetaSchema`: enough to address the emails without parsing the
 * attachment.
 */
export const returnMetaSchema = z.object({
  returnNumber: z.string().trim().min(1).max(64),
  /**
   * The vehicle's `FleetVehicle.id`, i.e. `Car.slug`.
   *
   * Carried alongside the plate from Phase 4, because the plate is a printed
   * string and the slug is the key the database is actually indexed on. The
   * two agree today; matching on the one that cannot be reformatted keeps
   * them from having to.
   */
  vehicleId: z.string().trim().min(1).max(120),
  customerName: z.string().trim().min(1).max(200),
  customerEmail: z.email().max(200),
  vehicleLabel: z.string().trim().min(1).max(200),
  plate: z.string().trim().min(1).max(40),
  mileageKm: z.number().int().min(0).max(MILEAGE_MAX_KM),
  language: z.enum(["de", "en"]),
});

export type ReturnMeta = z.infer<typeof returnMetaSchema>;

/**
 * Reference printed on the return document. Same construction as the pickup
 * contract number and for the same reason — nothing is stored in Phase 1, so
 * date + plate digits + random suffix stands in for a real sequence. The ZR
 * prefix keeps a return visually distinct from a ZA pickup in an inbox.
 */
export function buildReturnNumber(plate: string, now: Date = new Date()): string {
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");

  const plateDigits = plate.replace(/\D/g, "").slice(-6) || "000000";

  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  const random = new Uint8Array(4);
  crypto.getRandomValues(random);
  for (const byte of random) suffix += alphabet[byte % alphabet.length];

  return `ZR-${stamp}-${plateDigits}-${suffix}`;
}
