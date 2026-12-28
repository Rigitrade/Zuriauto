"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  Loader2,
  Share2,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import StepIndicator from "@/components/car-rental/booking/StepIndicator";
import { Input, inputClasses } from "@/components/ui/input";
import { TypedDateInput } from "@/components/ui/typed-date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/hooks/use-i18n";
import { publicCompany, withCompany, ZURIAUTO_IDENTITY, type PublicCompany } from "@/lib/company/identity";
import { withCompanyParam } from "@/lib/company/companyLink";
import type { CompanyFormProps } from "./RentalPickupWizard";
import {
  type FleetVehicle,
  FUEL_LEVELS,
  type FuelLevel,
} from "@/lib/rental/fleet";
import { asRentalLanguage, labelsFor, payHintFor } from "@/lib/rental/labels";
import { resolveCloseTime } from "@/lib/admin/closeTime";
import { toTypedDate } from "@/lib/rental/dateInput";
import { toZurichInput } from "@/lib/admin/rentalPeriod";
import { drivenKm, parseMileageKm } from "@/lib/rental/mileage";
import VehiclePicker from "./VehiclePicker";
import {
  buildReturnNumber,
  PAYMENT_METHODS,
  returnDetailsSchema,
  todayIso,
  type PaymentMethod,
} from "@/lib/rental/returnSchema";
import {
  RETURN_TOTAL_STEPS,
  returnSectionsOf,
  returnStepOfField,
  type ReturnSection,
} from "@/lib/rental/returnSteps";
import SignaturePad from "./SignaturePad";

/**
 * The vehicle return flow, the pickup contract's counterpart.
 *
 * Two steps, like /pickup since the lessor cut both down — the car and its
 * condition, then the payment, the renter and the signature. The split lives
 * in lib/rental/returnSteps.ts.
 *
 * The same offline posture as pickup: the PDF is built in the browser, the
 * only server call emails it, and a failed send still hands the customer
 * their signed document.
 */

const TOTAL_STEPS = RETURN_TOTAL_STEPS;

/** Separates a section from the one above it within a step. */
const SECTION_BREAK = "mt-8 border-t border-slate-200 pt-8";

type Status =
  | { kind: "editing" }
  | { kind: "building" }
  | { kind: "sending" }
  | { kind: "done"; outcome: "both" | "office" | "offline" | "failed" };

/** "" is unanswered; the schema rejects it, so nothing defaults on paper. */
type YesNo = "" | "yes" | "no";

interface FormState {
  vehicleId: string;
  mileageKm: string;
  mileagePickupKm: string;
  papersInside: YesNo;
  keyReturned: YesNo;
  boltRemoved: YesNo;
  fuelLevel: FuelLevel;
  cleanliness: "" | "clean" | "needsWash";
  damages: string;
  tickets: YesNo;
  ticketsNote: string;
  fullyPaid: YesNo;
  paymentMethods: PaymentMethod[];
  paidAmountChf: string;
  paidOn: string;
  hasDuePayment: YesNo;
  dueAmountChf: string;
  dueDate: string;
  dueMethod: "" | PaymentMethod;
  depositBack: YesNo;
  lastName: string;
  firstName: string;
  email: string;
  place: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  // Empty rather than a guess: the returnable list is fetched, so nothing is
  // known about it at module load. The effect below selects the only car when
  // there is only one.
  vehicleId: "",
  mileageKm: "",
  mileagePickupKm: "",
  papersInside: "",
  keyReturned: "",
  boltRemoved: "",
  fuelLevel: "full",
  cleanliness: "",
  damages: "",
  tickets: "",
  ticketsNote: "",
  fullyPaid: "",
  paymentMethods: [],
  paidAmountChf: "",
  paidOn: "",
  hasDuePayment: "",
  dueAmountChf: "",
  dueDate: "",
  dueMethod: "",
  depositBack: "",
  lastName: "",
  firstName: "",
  email: "",
  place: "Zurich",
  notes: "",
};

/**
 * "350", "350.50" and "1'350,50" all become francs; empty stays undefined.
 * NaN falls through to the schema, which reports it as a bad amount.
 */
function parseAmount(text: string): number | undefined {
  const cleaned = text.trim().replace(/[\s']/g, "").replace(",", ".");
  return cleaned === "" ? undefined : Number(cleaned);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export default function RentalReturnWizard({ companySlug, initialCompany }: CompanyFormProps = {}) {
  const { currentLanguage } = useI18n();
  const language = asRentalLanguage(currentLanguage);
  // The company these forms serve, from /api/fleet (multi-company phase B):
  // ZURIAUTO until the answer arrives, as the compiled-in fleet is.
  const [company, setCompany] = useState<PublicCompany>(() => initialCompany ?? publicCompany(ZURIAUTO_IDENTITY));
  const L = withCompany(labelsFor(language), company);
  const R = L.ret;

  const methodName: Record<PaymentMethod, string> = {
    cash: R.methodCash,
    twint: R.methodTwint,
    card: R.methodCard,
    bank: R.methodBank,
  };

  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [signature, setSignature] = useState<string | null>(null);
  // The counter-signature; optional, for when staff is present at the return.
  const [ownerSignature, setOwnerSignature] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Status>({ kind: "editing" });
  const [result, setResult] = useState<{
    url: string;
    fileName: string;
    returnNumber: string;
  } | null>(null);
  // Whether "Pay now" has been clicked and the method choice is showing.
  const [payChoiceOpen, setPayChoiceOpen] = useState(false);

  /**
   * The cars that can be handed back — those the table says are `rented`.
   *
   * Fetched rather than read from lib/rental/fleet.ts, which is a hard-coded
   * list of the nine cars the client started with. Rendering that list meant a
   * car added through /admin could never be selected, and since persistReturn
   * finds the rental *from the car*, it could never be returned either.
   *
   * Not `availableFleet` for a second reason: a car being returned is by
   * definition not available, so that list is the exact complement of the
   * right answer.
   */
  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(withCompanyParam("/api/fleet/?scope=return", companySlug))
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled || !payload) return;
        if (payload.company) {
          const next = payload.company as PublicCompany;
          setCompany(next);
          // The company's signing place, unless somebody already typed one.
          setForm((prev) =>
            prev.place === EMPTY_FORM.place ? { ...prev, place: next.signingPlace } : prev
          );
        }
        const list = payload.vehicles as FleetVehicle[];
        setVehicles(list);
        // One car out means there is nothing to choose; preselect it rather
        // than making somebody open a select with a single option.
        if (list.length === 1) {
          setForm((current) =>
            current.vehicleId ? current : { ...current, vehicleId: list[0].id }
          );
        }
      })
      .catch(() => {
        // Leaves the picker empty. The field is required, so the form refuses
        // to advance rather than submitting a return naming no car.
      });
    return () => {
      cancelled = true;
    };
  }, [companySlug]);

  const vehicle = useMemo(
    () => vehicles.find((candidate) => candidate.id === form.vehicleId),
    [vehicles, form.vehicleId]
  );

  /**
   * What the last prefill wrote, so choosing a different car replaces it
   * without overwriting anything the renter typed themselves.
   */
  const [prefilled, setPrefilled] = useState<Partial<FormState>>({});
  // Whether this rental is asked about the Bolt app (lib/rental/bolt.ts), as
  // the lookup for the chosen car says. Asked until it says otherwise.
  const [boltAsked, setBoltAsked] = useState(true);

  /**
   * Fills the renter step and the pickup mileage from the car's open rental.
   *
   * Every field stays editable, and a field the renter has already changed is
   * left alone. A failed or empty lookup leaves the form as it was before this
   * existed: typed by hand.
   */
  useEffect(() => {
    if (!form.vehicleId) return;
    let cancelled = false;
    fetch(withCompanyParam("/api/rental-return/prefill/", companySlug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ vehicleId: form.vehicleId }),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled) return;
        const found = payload?.prefill as {
          firstName: string;
          lastName: string;
          email: string;
          pickupMileageKm: number | null;
          startAt: string;
          asksBolt: boolean;
        } | null | undefined;
        // Asked unless the lookup says this rental is not: a failed lookup
        // asks one question too many rather than skip one that was due.
        const asked = found?.asksBolt ?? true;
        setBoltAsked(asked);
        setRentalStart(found ? new Date(found.startAt) : null);
        if (!asked) setForm((current) => ({ ...current, boltRemoved: "" }));
        const next: Partial<FormState> = found
          ? {
              firstName: found.firstName,
              lastName: found.lastName,
              email: found.email,
              mileagePickupKm:
                found.pickupMileageKm === null
                  ? ""
                  : String(found.pickupMileageKm),
            }
          : {};
        setForm((current) => {
          const updated = { ...current };
          for (const key of [
            "firstName",
            "lastName",
            "email",
            "mileagePickupKm",
          ] as const) {
            // Ours to replace: empty, or still exactly what we put there.
            const untouched =
              current[key] === "" || current[key] === prefilled[key];
            if (untouched) updated[key] = next[key] ?? "";
          }
          return updated;
        });
        setPrefilled(next);
      })
      .catch(() => {
        // The renter types the fields, as they always could.
      });
    return () => {
      cancelled = true;
    };
    // `prefilled` is read, not watched: the lookup belongs to the car.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.vehicleId, companySlug]);

  // When the rental began, from the same lookup; null while unknown.
  const [rentalStart, setRentalStart] = useState<Date | null>(null);

  /**
   * The return time somebody typed, as Zurich date and time (owner,
   * 28.12.2026). Null while nobody has, and then the boxes follow the clock
   * and the car came back at the moment of submitting.
   */
  const [typedReturn, setTypedReturn] = useState<{
    date: string;
    time: string;
  } | null>(null);
  const [returnDateWrong, setReturnDateWrong] = useState(false);
  // The boxes stay closed until the button is pressed, so nobody changes the
  // return time by accident.
  const [editingReturn, setEditingReturn] = useState(false);
  const returnDateBox = useRef<HTMLLabelElement>(null);

  // Ticks so a form left open does not show a time that disagrees with the
  // one the PDF records at submit. Set after mount for hydration's sake.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const [clockDate = "", clockTime = ""] = now
    ? toZurichInput(now.toISOString()).split("T")
    : [];
  const returnTime = typedReturn ?? { date: clockDate, time: clockTime };

  function changeReturn(part: Partial<{ date: string; time: string }>) {
    setTypedReturn({ ...returnTime, ...part });
    setErrors((prev) => ({ ...prev, returnedAt: "" }));
  }

  /** Opens the boxes; pressed again, drops what was typed for the clock. */
  function toggleReturnEdit() {
    if (editingReturn) {
      setTypedReturn(null);
      setReturnDateWrong(false);
      setErrors((prev) => ({ ...prev, returnedAt: "" }));
    }
    setEditingReturn(!editingReturn);
  }

  // Same viewport reset as the pickup flow: the result panel is far shorter
  // than the form it replaces.
  useEffect(() => {
    if (status.kind === "done") window.scrollTo({ top: 0, behavior: "auto" });
  }, [status.kind]);

  // Runs after the render that put the errors (and, after a schema
  // rejection, the step that shows them) on screen. See `showFirstError`.
  const [errorScroll, setErrorScroll] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (errorScroll === 0) return;
    formRef.current
      ?.querySelector('[role="alert"]')
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [errorScroll]);

  // Live, so the renter sees the distance as they type the readings. The
  // handover reading is usually already there, filled from the pickup.
  const returnedKm = parseMileageKm(form.mileageKm);
  const pickedUpKm = parseMileageKm(form.mileagePickupKm);
  const driven = drivenKm(returnedKm, pickedUpKm);
  const drivenHint =
    driven !== null
      ? R.drivenKmHint
      : returnedKm !== null && pickedUpKm !== null
        ? // Both read, return below handover: say so now, before "Weiter".
          L.errors.mileageBelowPickup
        : R.drivenKmPending;

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function toggleMethod(method: PaymentMethod) {
    set(
      "paymentMethods",
      form.paymentMethods.includes(method)
        ? form.paymentMethods.filter((entry) => entry !== method)
        : [...form.paymentMethods, method]
    );
  }

  function validateStep(target: number): boolean {
    const found: Record<string, string> = {};
    const sections = returnSectionsOf(target);
    const checks = (section: ReturnSection) => sections.includes(section);

    if (checks("vehicle")) {
      if (!vehicle) found.vehicleId = L.errors.vehicle;
      const returned = parseMileageKm(form.mileageKm);
      if (returned === null) found.mileageKm = L.errors.mileage;
      // Optional, so only a non-empty value is checked.
      const collected = form.mileagePickupKm.trim()
        ? parseMileageKm(form.mileagePickupKm)
        : undefined;
      if (collected === null) found.mileagePickupKm = L.errors.mileage;
      // A car cannot return with fewer kilometres than it left with. Checked
      // only once both readings parse, so the message is about the comparison
      // rather than about a half-typed number.
      if (returned !== null && collected != null && returned < collected) {
        found.mileageKm = L.errors.mileageBelowPickup;
      }
    }

    if (checks("condition")) {
      if (!form.papersInside) found.papersInside = L.errors.required;
      if (!form.keyReturned) found.keyReturned = L.errors.required;
      if (boltAsked && !form.boltRemoved) found.boltRemoved = L.errors.required;
      if (!form.cleanliness) found.cleanliness = L.errors.required;
    }

    if (checks("payment")) {
      if (!form.tickets) found.tickets = L.errors.required;
      if (!form.fullyPaid) found.fullyPaid = L.errors.required;
      // The same cross-field rules the schema enforces at submit, checked
      // here so the customer is stopped on the screen that owns the field.
      if (form.fullyPaid === "yes" && form.paymentMethods.length === 0) {
        found.paymentMethods = L.errors.paymentMethod;
      }
      // The amounts are optional; a filled value must still be a number.
      const paid = parseAmount(form.paidAmountChf);
      if (paid !== undefined && !(paid >= 0 && paid <= 1_000_000)) {
        found.paidAmountChf = L.errors.amount;
      }
      // Money cannot have been paid on a day that has not happened.
      if (form.paidOn && form.paidOn > todayIso()) {
        found.paidOn = L.errors.dateNotFuture;
      }
      if (!form.hasDuePayment) found.hasDuePayment = L.errors.required;
      if (form.hasDuePayment === "yes") {
        const due = parseAmount(form.dueAmountChf);
        if (due !== undefined && !(due >= 0 && due <= 1_000_000)) {
          found.dueAmountChf = L.errors.amount;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dueDate)) {
          found.dueDate = L.errors.dueDate;
        } else if (form.dueDate < todayIso()) {
          // "Will be paid on" a past date gives the office nothing to chase.
          found.dueDate = L.errors.dateNotPast;
        }
        if (!form.dueMethod) found.dueMethod = L.errors.required;
      }
      if (!form.depositBack) found.depositBack = L.errors.required;
    }

    if (checks("renter")) {
      if (!form.lastName.trim()) found.lastName = L.errors.required;
      if (!form.firstName.trim()) found.firstName = L.errors.required;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
        found.email = L.errors.email;
      }
      if (!signature) found.signature = L.errors.signature;
      // A half-typed date is never handed over by the box, so compare what is
      // on screen with what would be sent rather than quietly send the latter.
      const dateOnScreen = returnDateBox.current?.querySelector("input")?.value;
      if (dateOnScreen !== undefined && dateOnScreen !== toTypedDate(returnTime.date)) {
        found.returnedAt = L.errors.returnTime;
      } else if (typedReturn) {
        // The server's own rule, run here so the time is mended on screen. An
        // unknown start skips that one comparison; the server still makes it.
        const typed = resolveCloseTime(
          `${typedReturn.date}T${typedReturn.time}`,
          rentalStart ?? new Date(0),
          new Date()
        );
        if (returnDateWrong) found.returnedAt = L.errors.returnTime;
        else if (!typed.ok) {
          found.returnedAt =
            typed.code === "endInFuture"
              ? L.errors.returnInFuture
              : typed.code === "endBeforeStart"
              ? L.errors.returnBeforeStart
              : L.errors.returnTime;
        }
      }
    }

    setErrors(found);
    const valid = Object.keys(found).length === 0;
    if (!valid) showFirstError();
    return valid;
  }

  /**
   * Brings the first error on screen once it has rendered.
   *
   * With two long steps, the field that failed is usually far from the button
   * that was pressed. Every error message carries `role="alert"`, so the first
   * in document order is the first on the page.
   */
  function showFirstError() {
    setErrorScroll((n) => n + 1);
  }

  function next() {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function back() {
    setErrors({});
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit() {
    if (!validateStep(TOTAL_STEPS) || !vehicle || !signature) return;

    const parsed = returnDetailsSchema.safeParse({
      vehicleId: form.vehicleId,
      // Null if unreadable; the schema refuses it with the mileage message.
      mileageKm: parseMileageKm(form.mileageKm),
      mileagePickupKm: form.mileagePickupKm.trim()
        ? parseMileageKm(form.mileagePickupKm)
        : undefined,
      papersInside: form.papersInside,
      keyReturned: form.keyReturned,
      boltRemoved: boltAsked && form.boltRemoved ? form.boltRemoved : undefined,
      fuelLevel: form.fuelLevel,
      cleanliness: form.cleanliness,
      damages: form.damages,
      tickets: form.tickets,
      ticketsNote: form.ticketsNote,
      fullyPaid: form.fullyPaid,
      paymentMethods: form.paymentMethods,
      paidAmountChf: parseAmount(form.paidAmountChf),
      paidOn: form.paidOn,
      hasDuePayment: form.hasDuePayment,
      dueAmountChf: parseAmount(form.dueAmountChf),
      dueDate: form.dueDate,
      dueMethod: form.dueMethod || undefined,
      depositBack: form.depositBack,
      lastName: form.lastName,
      firstName: form.firstName,
      email: form.email,
      place: form.place,
      returnedAt: typedReturn
        ? `${typedReturn.date}T${typedReturn.time}`
        : undefined,
      notes: form.notes.trim() || undefined,
    });

    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        const message = issue.message as keyof typeof L.errors;
        found[key] = L.errors[message] ?? L.errors.required;
      }
      setErrors(found);
      // Send them back to the step that shows the first bad field, then to the
      // field itself. The earliest step wins, so the first error on screen is
      // the first one to fix.
      const steps = Object.keys(found).map(
        (field) => returnStepOfField(field) ?? 1
      );
      setStep(Math.min(...steps));
      showFirstError();
      return;
    }

    setStatus({ kind: "building" });

    try {
      const returnNumber = buildReturnNumber(vehicle.plate);
      const issuedAt = new Date();

      // pdf-lib arrives here the same way it does at pickup submit: loaded
      // when needed, off the critical path of a form opened on mobile data.
      const { buildReturnPdf } = await import("@/lib/rental/returnPdf");
      const bytes = await buildReturnPdf({
        details: parsed.data,
        vehicle,
        returnNumber,
        issuedAt,
        language,
        company,
        signaturePng: dataUrlToBytes(signature),
        ownerSignaturePng: ownerSignature
          ? dataUrlToBytes(ownerSignature)
          : undefined,
      });
      const pdf = new Blob([bytes as unknown as BlobPart], {
        type: "application/pdf",
      });

      const fileName = `${returnNumber}.pdf`;
      const url = URL.createObjectURL(pdf);
      setResult({ url, fileName, returnNumber });

      setStatus({ kind: "sending" });

      const body = new FormData();
      body.append("pdf", pdf, fileName);
      body.append(
        "meta",
        JSON.stringify({
          returnNumber,
          vehicleId: vehicle.id,
          customerName: `${parsed.data.firstName} ${parsed.data.lastName}`,
          customerEmail: parsed.data.email,
          vehicleLabel: vehicle.model,
          plate: vehicle.plate,
          mileageKm: parsed.data.mileageKm,
          language,
        })
      );
      // The full answers, so the return can be recorded rather than only read
      // off a PDF. Validated again server-side; see the route.
      body.append("details", JSON.stringify(parsed.data));
      // The signature travels beside the PDF for the same reason the pickup's
      // images do: it is inside the document, but a document is not a place to
      // look one up from.
      body.append(
        "asset:SIGNATURE",
        new Blob([dataUrlToBytes(signature) as unknown as BlobPart], {
          type: "image/png",
        }),
        "signature.png"
      );
      // Honeypot: a real customer never fills a field they cannot see.
      body.append("company", "");

      // Trailing slash, as at pickup: next.config.ts 308s the unslashed path
      // and fetch would re-upload the body to follow it.
      const response = await fetch(withCompanyParam("/api/rental-return/", companySlug), {
        method: "POST",
        body,
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          delivered?: "both" | "office";
        };
        setStatus({
          kind: "done",
          outcome: payload.delivered === "office" ? "office" : "both",
        });
        return;
      }

      const payload = await response.json().catch(() => ({}));
      setStatus({
        kind: "done",
        outcome: payload?.code === "mail-not-configured" ? "offline" : "failed",
      });
    } catch (error) {
      console.error("Return submission failed", error);
      setStatus({ kind: "done", outcome: "failed" });
    }
  }

  async function share() {
    if (!result) return;
    try {
      const blob = await (await fetch(result.url)).blob();
      const file = new File([blob], result.fileName, {
        type: "application/pdf",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: result.returnNumber });
      }
    } catch {
      // A cancelled share throws; nothing to recover from.
    }
  }

  // --- Result screen ---------------------------------------------------
  if (status.kind === "done" && result) {
    const { outcome } = status;
    const good = outcome === "both" || outcome === "office";

    const title =
      outcome === "both"
        ? R.result.successTitle
        : outcome === "office"
        ? R.result.partialTitle
        : outcome === "offline"
        ? R.result.offlineTitle
        : L.errors.sendFailed;

    const body =
      outcome === "both"
        ? R.result.successBody
        : outcome === "office"
        ? R.result.partialBody
        : R.result.offlineBody;

    return (
      <section className="bg-gradient-to-b from-slate-50 to-white py-16">
        <div className="container mx-auto max-w-xl px-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
            {good ? (
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
            ) : (
              <TriangleAlert className="mx-auto h-14 w-14 text-amber-500" />
            )}

            <h2 className="mt-4 text-xl font-semibold text-slate-900">
              {title}
            </h2>
            <p className="mt-2 text-slate-600">{body}</p>

            <p className="mt-4 text-sm text-slate-500">
              {R.result.referenceNumber}:{" "}
              <span className="font-mono font-medium text-slate-800">
                {result.returnNumber}
              </span>
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <a
                href={result.url}
                download={result.fileName}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-900"
              >
                <Download className="h-4 w-4" />
                {L.result.download}
              </a>

              <button
                type="button"
                onClick={share}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Share2 className="h-4 w-4" />
                {L.result.share}
              </button>
            </div>

            {/* An open balance noted on the report can be settled here and
                now; shown on every outcome, as at pickup. */}
            {(company.paymentUrl || company.twintUrl) && (
            <div className="mt-7 border-t border-slate-100 pt-6">
              <p className="text-sm text-slate-600">{payHintFor(language, L.result, company)}</p>

              {payChoiceOpen ? (
                <div className="mt-3 flex flex-col justify-center gap-2 sm:flex-row">
                  {company.paymentUrl && (
                  <a
                    href={company.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
                  >
                    <CreditCard className="h-4 w-4" />
                    {L.result.payWithCard}
                  </a>
                  )}
                  {company.twintUrl && (
                  <a
                    href={company.twintUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-700"
                  >
                    <Smartphone className="h-4 w-4" />
                    {L.result.payWithTwint}
                  </a>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setPayChoiceOpen(true)}
                  className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
                >
                  <CreditCard className="h-4 w-4" />
                  {L.result.payNow}
                </button>
              )}
            </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  const busy = status.kind === "building" || status.kind === "sending";

  // The sections on screen, in order. Every one but the first is set off from
  // the one above it, so a long step still reads as parts.
  const shown = returnSectionsOf(step);
  const sectionClass = (section: ReturnSection, base: string) =>
    shown[0] === section ? base : `${base} ${SECTION_BREAK}`;

  return (
    <section className="bg-gradient-to-b from-slate-50 to-white py-12 sm:py-16">
      <div className="container mx-auto max-w-2xl px-4">
        <header className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {R.pageTitle}
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            {R.pageIntro}
          </p>
        </header>

        <StepIndicator
          currentStep={step}
          totalSteps={TOTAL_STEPS}
          labels={[R.steps.vehicle, R.steps.payment]}
        />

        <div
          ref={formRef}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
        >
          {/* --- Vehicle ------------------------------------------------ */}
          {shown.includes("vehicle") && (
            <div className={sectionClass("vehicle", "space-y-5")}>
              <h2 className="text-lg font-semibold text-slate-900">
                {L.vehicle.heading}
              </h2>

              {/* The same picker the pickup form uses. The photograph earns
                  its place here too: a customer handing back one of six
                  identical Priuses picks the right row by looking at it, not
                  by reading six plates that differ in one digit.

                  No waiting-list notice on this side. An empty list here means
                  no car is out, and somebody standing at the desk with keys in
                  their hand does not need an offer to be emailed later — the
                  required field simply refuses to advance, which is the
                  behaviour this form already had. */}
              <Field label={L.vehicle.select} error={errors.vehicleId} required>
                <VehiclePicker
                  vehicles={vehicles}
                  value={form.vehicleId}
                  onChange={(id) => set("vehicleId", id)}
                  L={L}
                  language={language}
                  invalid={Boolean(errors.vehicleId)}
                />
              </Field>

              <Field
                label={R.mileageReturn}
                hint={L.vehicle.mileageHint}
                error={errors.mileageKm}
                required
              >
                <Input
                  inputMode="numeric"
                  value={form.mileageKm}
                  onChange={(e) => set("mileageKm", e.target.value)}
                  placeholder="66000"
                />
              </Field>

              <Field
                label={R.mileagePickup}
                hint={R.mileagePickupHint}
                error={errors.mileagePickupKm}
              >
                <Input
                  inputMode="numeric"
                  value={form.mileagePickupKm}
                  onChange={(e) => set("mileagePickupKm", e.target.value)}
                  placeholder="65500"
                />
              </Field>

              {/* Return minus handover (owner, 01.11.2026). Worked out, not
                  typed, so it cannot disagree with the two readings above —
                  and the report prints the same figure. */}
              <Field label={R.drivenKm} hint={drivenHint}>
                <div
                  aria-live="polite"
                  className="flex h-10 items-center rounded-md border border-input bg-slate-50 px-3 text-sm font-medium tabular-nums text-slate-800"
                >
                  {driven === null
                    ? "—"
                    : `${driven.toLocaleString("de-CH").replace(/’/g, "'")} km`}
                </div>
              </Field>

              <Field label={L.vehicle.fuel} required>
                <div className="grid grid-cols-5 gap-1.5">
                  {FUEL_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => set("fuelLevel", level)}
                      className={`rounded-md border px-1 py-2 text-xs transition-colors sm:text-sm ${
                        form.fuelLevel === level
                          ? "border-slate-800 bg-slate-800 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {level === "empty"
                        ? L.vehicle.fuelEmpty
                        : level === "full"
                        ? L.vehicle.fuelFull
                        : level}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          )}

          {/* --- Condition ---------------------------------------------- */}
          {shown.includes("condition") && (
            <div className={sectionClass("condition", "space-y-5")}>
              <h2 className="text-lg font-semibold text-slate-900">
                {R.conditionHeading}
              </h2>

              <ChoiceField
                label={R.papers}
                value={form.papersInside}
                onChange={(value) => set("papersInside", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.papersInside}
                required
              />

              <ChoiceField
                label={R.key}
                value={form.keyReturned}
                onChange={(value) => set("keyReturned", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.keyReturned}
                required
              />

              {boltAsked && (
                <ChoiceField
                  label={R.bolt}
                  value={form.boltRemoved}
                  onChange={(value) => set("boltRemoved", value)}
                  options={[
                    { value: "yes", label: R.yes },
                    { value: "no", label: R.no },
                  ]}
                  error={errors.boltRemoved}
                  required
                />
              )}

              <ChoiceField
                label={R.clean}
                value={form.cleanliness}
                onChange={(value) => set("cleanliness", value)}
                options={[
                  { value: "clean", label: R.cleanYes },
                  { value: "needsWash", label: R.cleanNeedsWash },
                ]}
                error={errors.cleanliness}
                required
              />

              <Field label={R.damages} hint={R.damagesHint}>
                <Textarea
                  value={form.damages}
                  onChange={(e) => set("damages", e.target.value)}
                  placeholder={R.damagesNone}
                  rows={3}
                />
              </Field>
            </div>
          )}

          {/* --- Payment ------------------------------------------------ */}
          {shown.includes("payment") && (
            <div className={sectionClass("payment", "space-y-5")}>
              <h2 className="text-lg font-semibold text-slate-900">
                {R.paymentHeading}
              </h2>

              <ChoiceField
                label={R.tickets}
                value={form.tickets}
                onChange={(value) => set("tickets", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.tickets}
                required
              />

              {form.tickets === "yes" && (
                <Field label={R.ticketsNote}>
                  <Textarea
                    value={form.ticketsNote}
                    onChange={(e) => set("ticketsNote", e.target.value)}
                    rows={2}
                  />
                </Field>
              )}

              <ChoiceField
                label={R.fullyPaid}
                value={form.fullyPaid}
                onChange={(value) => set("fullyPaid", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.fullyPaid}
                required
              />

              <Field label={R.methods} error={errors.paymentMethods}>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHODS.map((method) => (
                    <label
                      key={method}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm transition-colors ${
                        form.paymentMethods.includes(method)
                          ? "border-slate-800 bg-slate-50 text-slate-900"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.paymentMethods.includes(method)}
                        onChange={() => toggleMethod(method)}
                        className="h-4 w-4 accent-slate-800"
                      />
                      {methodName[method]}
                    </label>
                  ))}
                </div>
              </Field>

              {/* The Abrechnung figures from the paper protocol. Optional:
                  the office holds the invoice, so a customer without the
                  numbers to hand is not blocked. */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={R.paidAmount} error={errors.paidAmountChf}>
                  <Input
                    inputMode="decimal"
                    value={form.paidAmountChf}
                    onChange={(e) => set("paidAmountChf", e.target.value)}
                    placeholder="350"
                  />
                </Field>

                <Field label={R.paidOn} error={errors.paidOn}>
                  {/* Bounded at today, so nothing can be recorded as paid on
                      a day that has not happened. Set only after mount: this
                      page is prerendered, and a date computed at build time
                      would not match the browser's.

                      Typed DD.MM.YYYY rather than the native control, which
                      renders in the browser's locale — see TypedDateInput. */}
                  <TypedDateInput
                    value={form.paidOn}
                    max={now ? todayIso(now) : undefined}
                    onChange={(next) => set("paidOn", next)}
                    placeholder={R.datePlaceholder}
                    className={inputClasses}
                  />
                </Field>
              </div>

              <ChoiceField
                label={R.duePayment}
                value={form.hasDuePayment}
                onChange={(value) => set("hasDuePayment", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.hasDuePayment}
                required
              />

              {form.hasDuePayment === "yes" && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label={R.dueAmount} error={errors.dueAmountChf}>
                    <Input
                      inputMode="decimal"
                      value={form.dueAmountChf}
                      onChange={(e) => set("dueAmountChf", e.target.value)}
                      placeholder="500"
                    />
                  </Field>

                  <Field label={R.dueDate} error={errors.dueDate} required>
                    {/* Today or later: a promise to pay cannot point back. */}
                    <TypedDateInput
                      value={form.dueDate}
                      min={now ? todayIso(now) : undefined}
                      onChange={(next) => set("dueDate", next)}
                      placeholder={R.datePlaceholder}
                      className={inputClasses}
                    />
                  </Field>

                  <Field label={R.dueMethod} error={errors.dueMethod} required>
                    <select
                      value={form.dueMethod}
                      onChange={(e) =>
                        set(
                          "dueMethod",
                          e.target.value as FormState["dueMethod"]
                        )
                      }
                      className="h-10 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
                    >
                      <option value="">{L.vehicle.selectPlaceholder}</option>
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {methodName[method]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}

              <ChoiceField
                label={R.deposit}
                value={form.depositBack}
                onChange={(value) => set("depositBack", value)}
                options={[
                  { value: "yes", label: R.yes },
                  { value: "no", label: R.no },
                ]}
                error={errors.depositBack}
                required
              />
            </div>
          )}

          {/* --- Renter and signature ----------------------------------- */}
          {shown.includes("renter") && (
            <div className={sectionClass("renter", "space-y-6")}>
              <div className="space-y-5">
                <h2 className="text-lg font-semibold text-slate-900">
                  {R.renterHeading}
                </h2>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    label={L.details.lastName}
                    error={errors.lastName}
                    required
                  >
                    <Input
                      value={form.lastName}
                      onChange={(e) => set("lastName", e.target.value)}
                      autoComplete="family-name"
                    />
                  </Field>

                  <Field
                    label={L.details.firstName}
                    error={errors.firstName}
                    required
                  >
                    <Input
                      value={form.firstName}
                      onChange={(e) => set("firstName", e.target.value)}
                      autoComplete="given-name"
                    />
                  </Field>
                </div>

                <Field
                  label={L.details.email}
                  hint={R.emailHint}
                  error={errors.email}
                  required
                >
                  <Input
                    type="email"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                    autoComplete="email"
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-slate-900">
                  {R.renterSignature}
                </h3>
                <SignaturePad
                  language={language}
                  onChange={(dataUrl) => {
                    setSignature(dataUrl);
                    if (dataUrl) {
                      setErrors((prev) => ({ ...prev, signature: "" }));
                    }
                  }}
                />
                {errors.signature && (
                  <p role="alert" className="text-sm text-rose-600">
                    {errors.signature}
                  </p>
                )}
              </div>

              {/* Optional counter-signature for when a ZURIAUTO person is
                  present at the return; a key-drop return skips it and the
                  PDF prints an empty signature line instead. */}
              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-slate-900">
                  {R.ownerSignature}{" "}
                  <span className="text-sm font-normal text-slate-500">
                    {R.optional}
                  </span>
                </h3>
                <SignaturePad language={language} onChange={setOwnerSignature} />
              </div>

              <div className="space-y-2">
                <Label className="text-slate-700">{R.returnedAt}</Label>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="col-span-2 space-y-1 sm:col-span-1">
                    <span className="block text-xs text-slate-500">
                      {L.signature.placeOnly}
                    </span>
                    <Input
                      className="h-10"
                      value={form.place}
                      onChange={(e) => set("place", e.target.value)}
                      placeholder={L.signature.placeOnly}
                      aria-label={L.signature.placeOnly}
                    />
                  </div>

                  {/* Editable since 28.12.2026: the form is not always
                      filled in the moment the car comes back. */}
                  <label ref={returnDateBox} className="space-y-1">
                    <span className="block text-xs text-slate-500">
                      {L.signature.dateOnly}
                    </span>
                    {editingReturn ? (
                      <TypedDateInput
                        value={returnTime.date}
                        onChange={(date) => changeReturn({ date })}
                        onValidityChange={setReturnDateWrong}
                        placeholder={R.datePlaceholder}
                        className={`${inputClasses} h-10`}
                      />
                    ) : (
                      <span className="flex h-10 items-center text-sm font-medium text-slate-900">
                        {toTypedDate(returnTime.date)}
                      </span>
                    )}
                  </label>
                  <label className="space-y-1">
                    <span className="block text-xs text-slate-500">
                      {L.signature.timeOnly}
                    </span>
                    {editingReturn ? (
                      <Input
                        type="time"
                        className="h-10"
                        value={returnTime.time}
                        onChange={(e) => changeReturn({ time: e.target.value })}
                      />
                    ) : (
                      <span className="flex h-10 items-center text-sm font-medium text-slate-900">
                        {returnTime.time}
                      </span>
                    )}
                  </label>
                </div>

                {errors.returnedAt ? (
                  <p role="alert" className="text-sm text-rose-600">
                    {errors.returnedAt}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">{R.returnedAtHint}</p>
                )}

                <button
                  type="button"
                  onClick={toggleReturnEdit}
                  aria-expanded={editingReturn}
                  className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  {editingReturn ? R.useCurrentTime : R.changeReturnDate}
                </button>
              </div>

              <Field label={`${R.notes} ${R.optional}`}>
                <Textarea
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  maxLength={2000}
                  rows={3}
                />
              </Field>
            </div>
          )}

          {/* --- Navigation --- */}
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-100 pt-6">
            <button
              type="button"
              onClick={back}
              disabled={step === 1 || busy}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:invisible"
            >
              <ArrowLeft className="h-4 w-4" />
              {language === "de" ? "Zurück" : "Back"}
            </button>

            {step < TOTAL_STEPS ? (
              <button
                type="button"
                onClick={next}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-900"
              >
                {language === "de" ? "Weiter" : "Next"}
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-900 disabled:opacity-60"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {status.kind === "building"
                  ? L.submit.working
                  : status.kind === "sending"
                  ? L.submit.sending
                  : R.submit}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * A question answered by picking exactly one of a few options — the return
 * form's yes/no rows and the clean/needs-wash row. Buttons rather than radio
 * dots, matching the fuel gauge control the pickup flow established.
 */
function ChoiceField<T extends string>({
  label,
  value,
  onChange,
  options,
  error,
  required,
}: {
  label: string;
  value: "" | T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  error?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-slate-700">
        {label}
        {required && <span className="-ml-1 text-rose-500">*</span>}
      </Label>
      <div
        className={`grid gap-2 ${
          options.length === 2 ? "grid-cols-2" : "grid-cols-3"
        }`}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={`rounded-md border px-3 py-2 text-sm transition-colors ${
              value === option.value
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-slate-700">
        {label}
        {required && <span className="-ml-1 text-rose-500">*</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && (
        <p role="alert" className="text-sm text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}
