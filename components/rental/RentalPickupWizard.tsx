"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Loader2,
  Share2,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import StepIndicator from "@/components/car-rental/booking/StepIndicator";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/hooks/use-i18n";
import { publicCompany, withCompany, ZURIAUTO_IDENTITY, type PublicCompany } from "@/lib/company/identity";
import { withCompanyParam } from "@/lib/company/companyLink";
import { noCarForPartner } from "@/lib/rental/labels";
import { GTC_DATE, type GtcLanguage } from "@/locales/gtc";
import {
  availableFleet,
  FUEL_LEVELS,
  type FleetVehicle,
  type FuelLevel,
} from "@/lib/rental/fleet";
import { asRentalLanguage, labelsFor, payHintFor } from "@/lib/rental/labels";
import { parseMileageKm } from "@/lib/rental/mileage";
import {
  GTC_CONFIRMATIONS,
  type GtcConfirmationKey,
} from "@/lib/rental/gtcConfirmations";
import {
  PICKUP_TOTAL_STEPS,
  sectionsOf,
  stepOfField,
  type PickupSection,
} from "@/lib/rental/pickupSteps";
import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  PRIORITY_COUNT,
} from "@/lib/rental/countries";
import {
  recompress,
  toUint8Array,
  type CapturedDocument,
} from "@/lib/rental/imageCompress";
import {
  ageOn,
  buildContractNumber,
  contractDetailsSchema,
  type ContractDetails,
} from "@/lib/rental/schema";
import {
  formatDateInput,
  parseTypedDate,
  toTypedDate,
} from "@/lib/rental/dateInput";
import RentalTermsStep, {
  EMPTY_TERMS,
  toRentalTerms,
  type TermsFormState,
} from "./RentalTermsStep";
import { rentalTermsSchema } from "@/lib/rental/terms";
import AvailabilityNotice from "./AvailabilityNotice";
import VehiclePicker from "./VehiclePicker";
import GtcAcceptance from "./GtcAcceptance";
import PhotoCapture from "./PhotoCapture";
import SignaturePad from "./SignaturePad";

/**
 * The pickup contract flow.
 *
 * Everything up to the PDF happens in the browser; the only server call sends
 * the finished document by email. If that call fails for any reason the
 * customer is still handed the PDF, because losing a completed signature and
 * two document photos to a mail error is the worst outcome available here.
 */

const TOTAL_STEPS = PICKUP_TOTAL_STEPS;

/** Separates a section from the one above it within a step. */
const SECTION_BREAK = "mt-8 border-t border-slate-200 pt-8";

/**
 * Vercel caps a serverless request body near 4.5 MB.
 *
 * Halved in Phase 2, because the images now travel twice — embedded in the PDF
 * and again as loose files so they can be stored under their own keys. The
 * recompress-and-retry path has to trigger at roughly half the old threshold
 * to leave room for both copies.
 */
const SOFT_LIMIT = 1.8 * 1024 * 1024;
const HARD_LIMIT = 2.1 * 1024 * 1024;

const MAX_CONDITION_PHOTOS = 4;

/**
 * The errors each terms field can be blamed for, by the keys `validateStep`
 * files them under. A changed start can also mend an end that came before it.
 */
const TERMS_ERRORS_OF: Record<keyof TermsFormState, string[]> = {
  type: ["amount", "endAt", "totalWeeks"],
  startDate: ["startAt", "endAt"],
  startTime: ["startAt", "endAt"],
  totalWeeks: ["totalWeeks"],
  endDate: ["endAt"],
  endTime: ["endAt"],
  amount: ["amount"],
  deposit: ["deposit"],
  paymentMethod: ["paymentMethod"],
};

type Status =
  | { kind: "editing" }
  | { kind: "building" }
  | { kind: "sending" }
  | {
      kind: "done";
      // "stored" is new in Phase 2: the contract is recorded but no email went
      // out. Distinct from "failed", where nothing was recorded at all.
      outcome: "both" | "office" | "stored" | "offline" | "failed";
    };

interface FormState {
  vehicleId: string;
  mileageKm: string;
  fuelLevel: FuelLevel;
  existingDamage: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  mobile: string;
  email: string;
  place: string;
}

/**
 * The four identity images, in the order they appear in the PDF.
 *
 * Held as a keyed record rather than four pieces of state so validation and
 * the oversize retry can iterate them instead of repeating themselves.
 */
const DOCUMENT_SLOTS = [
  // Front camera: this one is a photo of the customer, not of a document —
  // which is also why it is the one slot that does not accept a PDF.
  {
    key: "portrait",
    label: "portrait",
    error: "portraitPhoto",
    facing: "user",
  },
  { key: "idFront", label: "idFront", error: "idFrontPhoto", pdf: true },
  { key: "idBack", label: "idBack", error: "idBackPhoto", pdf: true },
  {
    key: "licenceFront",
    label: "licenceFront",
    error: "licenceFrontPhoto",
    pdf: true,
  },
  {
    key: "licenceBack",
    label: "licenceBack",
    error: "licenceBackPhoto",
    pdf: true,
  },
] as const;

type DocumentKey = (typeof DOCUMENT_SLOTS)[number]["key"];

/** Wizard slot to database asset kind. */
const SLOT_TO_KIND: Record<DocumentKey, string> = {
  portrait: "PORTRAIT",
  idFront: "ID_FRONT",
  idBack: "ID_BACK",
  licenceFront: "LICENCE_FRONT",
  licenceBack: "LICENCE_BACK",
};

/** One row from POST /api/customers/lookup. */
interface LookupMatch {
  firstName: string;
  lastName: string;
  /** ISO. The birth-date field holds DD.MM.YYYY, so this is converted on apply. */
  birthDate: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  rentalCount: number;
  firstRentalAt: string | null;
  documentsOnFile: {
    contractNumber: string;
    signedAt: string;
    reuseToken: string;
  } | null;
}

/** A photo or, for the document sides, an uploaded PDF carried through as-is. */
type DocumentImages = Record<DocumentKey, CapturedDocument | null>;

const EMPTY_DOCUMENTS: DocumentImages = {
  portrait: null,
  idFront: null,
  idBack: null,
  licenceFront: null,
  licenceBack: null,
};

const EMPTY_FORM: FormState = {
  vehicleId: availableFleet.length === 1 ? availableFleet[0].id : "",
  mileageKm: "",
  fuelLevel: "full",
  existingDamage: "",
  lastName: "",
  firstName: "",
  birthDate: "",
  street: "",
  postalCode: "",
  city: "",
  country: DEFAULT_COUNTRY,
  mobile: "",
  email: "",
  place: "Zurich",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** `DD.MM.YYYY` — the same shape the PDF prints. */
function formatDatePart(date: Date): string {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/** `HH:MM`, 24-hour, as Switzerland writes it. */
function formatTimePart(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Phase C (16.11.2026): a partner's page (`/<slug>/pickup/`) names its
 * company, and every call the form makes carries that name. ZURIAUTO's own
 * page passes nothing and works exactly as before.
 */
export interface CompanyFormProps {
  companySlug?: string;
  /** The partner's name and links, so its renter never sees ZURIAUTO's. */
  initialCompany?: PublicCompany;
}

export default function RentalPickupWizard({ companySlug, initialCompany }: CompanyFormProps = {}) {
  const { currentLanguage } = useI18n();
  const language = asRentalLanguage(currentLanguage);
  // The company these forms serve, from /api/fleet (multi-company phase B):
  // ZURIAUTO until the answer arrives, as the compiled-in fleet is.
  const [company, setCompany] = useState<PublicCompany>(() => initialCompany ?? publicCompany(ZURIAUTO_IDENTITY));
  const L = withCompany(labelsFor(language), company);

  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [terms, setTerms] = useState<TermsFormState>(EMPTY_TERMS);
  /**
   * The picker options, from the database.
   *
   * Seeded with the compiled-in fleet so the form is usable on first paint and
   * still works if the request fails — a car at the kerb with a customer
   * beside it is not the moment to discover the fleet endpoint is down. The
   * response, when it arrives, is authoritative: it reflects what is actually
   * available.
   */
  // A partner's page starts empty: the compiled-in list is ZURIAUTO's cars.
  const [vehicles, setVehicles] = useState<FleetVehicle[]>(() => (companySlug ? [] : availableFleet));
  const [documents, setDocuments] = useState<DocumentImages>(EMPTY_DOCUMENTS);

  /**
   * The documents a returning customer already has on file, once the operator
   * has pressed Check and a match was found.
   *
   * `null` covers three cases deliberately not distinguished here — not looked
   * up, nothing found, and found but with no complete document set — because
   * all three lead to the same thing: photograph them now.
   */
  const [onFile, setOnFile] = useState<{
    contractNumber: string;
    signedAt: string;
    reuseToken: string;
  } | null>(null);
  /** The attestation that the originals were seen. Reuse path only. */
  const [identityChecked, setIdentityChecked] = useState(false);
  const [lookupState, setLookupState] = useState<
    "idle" | "checking" | "none" | "failed" | "busy"
  >("idle");
  /** Set only when one number matched more than one person. */
  const [candidates, setCandidates] = useState<LookupMatch[] | null>(null);

  const [conditionPhotos, setConditionPhotos] = useState<
    (CapturedDocument | null)[]
  >([null]);
  const [signature, setSignature] = useState<string | null>(null);
  const [gtcAccepted, setGtcAccepted] = useState(false);
  const [acceptedAt, setAcceptedAt] = useState<string | null>(null);
  /** When each GTC Art. 15 box was ticked; null while it is not. */
  const [confirmedAt, setConfirmedAt] = useState<
    Record<GtcConfirmationKey, string | null>
  >({ truthfulInfoConfirmedAt: null, deceptionNoticeConfirmedAt: null });
  const allConfirmed = GTC_CONFIRMATIONS.every(({ key }) => confirmedAt[key]);
  /**
   * Which language version of the terms the customer reads, independent of the
   * interface language. Recorded on the contract, so it must be the version
   * they actually saw — including French, which the site UI does not offer.
   */
  const [gtcLanguage, setGtcLanguage] = useState<GtcLanguage>(language);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Status>({ kind: "editing" });
  const [result, setResult] = useState<{
    url: string;
    fileName: string;
    contractNumber: string;
  } | null>(null);
  // Whether "Pay now" has been clicked and the method choice is showing.
  const [payChoiceOpen, setPayChoiceOpen] = useState(false);

  const vehicle = useMemo(
    () => vehicles.find((candidate) => candidate.id === form.vehicleId),
    [vehicles, form.vehicleId]
  );

  /**
   * The reading the form filled in itself, from the car's last return (owner,
   * 28.12.2026). Choosing another car replaces it; a figure somebody typed is
   * left alone.
   */
  const filledMileage = useRef("");
  const lastMileageKm = vehicle?.lastMileageKm;
  useEffect(() => {
    const next = lastMileageKm === undefined ? "" : String(lastMileageKm);
    const previous = filledMileage.current;
    filledMileage.current = next;
    setForm((current) =>
      current.mileageKm === "" || current.mileageKm === previous
        ? { ...current, mileageKm: next }
        : current
    );
    if (next) setErrors((current) => ({ ...current, mileageKm: "" }));
  }, [form.vehicleId, lastMileageKm]);

  /**
   * Whether the fleet endpoint has answered.
   *
   * Needed to tell two states apart that used to look identical: "the request
   * failed, so fall back to the bundled list" and "the request succeeded and
   * every car is out". The old code treated an empty response as a failure and
   * kept showing ten cars that were all rented — which is the one case where
   * the fallback actively lies.
   */
  const [fleetLoaded, setFleetLoaded] = useState(false);

  /**
   * Nothing to hire, as opposed to not knowing yet.
   *
   * Both halves matter: `fleetLoaded` rules out a failed request, which falls
   * back to the bundled list and must not put a "no cars" notice on screen
   * over a network blip.
   */
  const noCarsAvailable = fleetLoaded && vehicles.length === 0;

  useEffect(() => {
    let cancelled = false;
    fetch(withCompanyParam("/api/fleet/", companySlug))
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.vehicles) return;
        if (payload.company) {
          const next = payload.company as PublicCompany;
          setCompany(next);
          // The company's signing place, unless somebody already typed one.
          setForm((prev) =>
            prev.place === EMPTY_FORM.place ? { ...prev, place: next.signingPlace } : prev
          );
        }
        // Set even when empty. An empty fleet is an answer, not a failure,
        // and it is the answer that puts the waiting-list form on screen.
        setVehicles(payload.vehicles as FleetVehicle[]);
        setFleetLoaded(true);
      })
      .catch(() => {
        // Keep the compiled-in list. Logged, not surfaced: the form works.
        console.warn("[apply] fleet endpoint unavailable, using the bundled list");
      });
    return () => {
      cancelled = true;
    };
  }, [companySlug]);

  // The stamp shown next to the place. Ticks so a form left open for ten
  // minutes does not display a time that disagrees with the one the PDF
  // records at submit.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const at = new Date();
    setNow(at);
    // Defaulted here rather than in EMPTY_TERMS: the page is statically
    // prerendered, so a start time computed at module scope would differ
    // between server and browser and hydration would complain.
    setTerms((current) =>
      current.startDate
        ? current
        : {
            ...current,
            startDate: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
            startTime: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
          }
    );
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  /**
   * Brings the result screen into view.
   *
   * Submit happens at the foot of the long last step, so replacing the form with
   * the much shorter result panel left the viewport parked over the footer — the
   * customer saw contact details instead of their download, share and payment
   * buttons.
   *
   * Instant rather than smooth: the content has been swapped wholesale, so
   * animating a scroll through a page that no longer exists reads as a glitch.
   * The step navigation keeps its smooth scroll, where the content persists.
   */
  useEffect(() => {
    if (status.kind === "done") window.scrollTo({ top: 0, behavior: "auto" });
  }, [status.kind]);

  // Runs after the render that put the errors (and, after a server-side
  // rejection, the step that shows them) on screen. See `showFirstError`.
  const [errorScroll, setErrorScroll] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (errorScroll === 0) return;
    formRef.current
      ?.querySelector('[role="alert"]')
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [errorScroll]);

  const birthDatePickerRef = useRef<HTMLInputElement | null>(null);

  /**
   * Bounds for the native picker, so it cannot offer a future date or one a
   * century and a half ago.
   *
   * Derived from `now` rather than computed during render: this page is
   * statically prerendered, so a date calculated at build time would not match
   * the one the browser calculates and hydration would complain.
   */
  const birthDateBounds = useMemo(() => {
    if (!now) return undefined;
    const iso = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return {
      min: iso(new Date(now.getFullYear() - 120, now.getMonth(), now.getDate())),
      max: iso(now),
    };
  }, [now]);

  /**
   * Opens the platform date picker.
   *
   * `showPicker` is the supported route on Chrome, Edge and Safari 16+, but it
   * must come from a user gesture and throws if the browser declines. Older
   * Safari and some Android browsers open the native wheel on a plain click
   * instead, so that is the fallback rather than leaving the button dead.
   */
  function openBirthDatePicker() {
    const el = birthDatePickerRef.current;
    if (!el) return;
    try {
      el.showPicker();
      return;
    } catch {
      // Fall through to the click fallback below.
    }
    el.focus();
    el.click();
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  /**
   * Takes the terms as edited and clears the errors the edit answers, as `set`
   * does for the other fields. Left standing, an error would also hide the
   * hint under its field — the daily total among them — until the next press
   * of Next.
   */
  function changeTerms(next: TermsFormState) {
    const answered = (Object.keys(next) as (keyof TermsFormState)[])
      .filter((key) => next[key] !== terms[key])
      .flatMap((key) => TERMS_ERRORS_OF[key]);
    setTerms(next);
    if (answered.length === 0) return;
    setErrors((prev) => {
      const rest = { ...prev };
      for (const key of answered) delete rest[key];
      return rest;
    });
  }

  function acceptGtc(accepted: boolean) {
    setGtcAccepted(accepted);
    setAcceptedAt(accepted ? new Date().toISOString() : null);
    if (accepted) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.gtc;
        return next;
      });
    }
  }

  function confirmArticle(key: GtcConfirmationKey, confirmed: boolean) {
    setConfirmedAt((prev) => {
      const next = {
        ...prev,
        [key]: confirmed ? new Date().toISOString() : null,
      };
      if (GTC_CONFIRMATIONS.every(({ key }) => next[key])) {
        setErrors((errs) => {
          const rest = { ...errs };
          delete rest.confirm;
          return rest;
        });
      }
      return next;
    });
  }

  function validateStep(target: number): boolean {
    const found: Record<string, string> = {};
    const sections = sectionsOf(target);
    const checks = (section: PickupSection) => sections.includes(section);

    if (checks("vehicle")) {
      if (!vehicle) found.vehicleId = L.errors.vehicle;
      if (parseMileageKm(form.mileageKm) === null) {
        found.mileageKm = L.errors.mileage;
      }
    }

    if (checks("terms")) {
      const parsed = rentalTermsSchema.safeParse(toRentalTerms(terms));
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? "form");
          // Both amount fields share one input, so both land on `amount`.
          const field =
            key === "weeklyAmountCents" || key === "dailyAmountCents"
              ? "amount"
              : key === "depositCents"
                ? "deposit"
                : key;
          const message = issue.message as keyof typeof L.errors;
          found[field] =
            L.errors[message] ??
            L.errors[field as keyof typeof L.errors] ??
            L.errors.required;
        }
      }
    }

    if (checks("details")) {
      for (const key of [
        "lastName",
        "firstName",
        "street",
        "postalCode",
        "city",
        "mobile",
      ] as const) {
        if (!form[key].trim()) found[key] = L.errors.required;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
        found.email = L.errors.email;
      }
      // `ageOn` is the schema's own rule rather than a second calculation
      // here. The previous division by 365.25 could disagree with it within a
      // day of a birthday, letting the form advance on an age the schema then
      // rejected at submit — after the customer had signed.
      const birthDateIso = parseTypedDate(form.birthDate);
      if (!birthDateIso) {
        found.birthDate = L.errors.birthDate;
      } else {
        const age = ageOn(birthDateIso);
        if (age < 18) found.birthDate = L.errors.minor;
        else if (age >= 120) found.birthDate = L.errors.birthDate;
      }
    }

    if (checks("details") && !form.country.trim()) {
      found.country = L.errors.country;
    }

    if (checks("documents")) {
      if (onFile) {
        // The photographs are not required, but the attestation that stands in
        // their place is — and the server enforces the same rule.
        if (!identityChecked) found.identityChecked = L.errors.identityCheck;
      } else {
        for (const slot of DOCUMENT_SLOTS) {
          if (!documents[slot.key]) found[slot.key] = L.errors[slot.error];
        }
      }
    }

    if (checks("sign")) {
      if (!gtcAccepted) found.gtc = L.errors.gtc;
      if (!allConfirmed) found.confirm = L.errors.confirm;
      if (!signature) found.signature = L.errors.signature;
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
   * that was pressed; scrolling to the top, as five short steps could, would
   * leave the person hunting for it. Every error message carries
   * `role="alert"`, so the first in document order is the first on the page.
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

  /**
   * Looks the number up and fills what we already know.
   *
   * On a button rather than on every complete-looking number: a lookup reads
   * personal data and is audited, so it should be one deliberate act per
   * customer instead of one per typo.
   */
  async function checkPhone() {
    setLookupState("checking");
    setCandidates(null);
    try {
      const response = await fetch(withCompanyParam("/api/customers/lookup/", companySlug), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: form.mobile }),
      });
      // 429 is not a failure, and telling the office it was one is how a
      // customer already in the database gets typed in by hand. It means the
      // fence is full for a few minutes; pressing Check again later works.
      if (response.status === 429) {
        setLookupState("busy");
        return;
      }
      if (!response.ok) throw new Error(String(response.status));

      const matches: LookupMatch[] = (await response.json()).matches;
      if (matches.length === 0) {
        setLookupState("none");
        return;
      }
      if (matches.length > 1) {
        // Rare, and the person is standing right there — so the operator
        // chooses rather than the form guessing.
        setCandidates(matches);
        setLookupState("idle");
        return;
      }
      applyMatch(matches[0]);
    } catch {
      // A failed lookup must never block a handover. The form stays usable and
      // the operator types the details, exactly as before this feature existed.
      setLookupState("failed");
    }
  }

  function applyMatch(match: LookupMatch) {
    setForm((previous) => ({
      ...previous,
      lastName: match.lastName,
      firstName: match.firstName,
      // The field is DD.MM.YYYY and the API is ISO.
      birthDate: toTypedDate(match.birthDate),
      street: match.street,
      postalCode: match.postalCode,
      city: match.city,
      country: match.country,
      email: match.email,
    }));
    setOnFile(match.documentsOnFile);
    setIdentityChecked(false);
    setCandidates(null);
    setLookupState("idle");
    // Prefilled fields clear whatever the operator was told about them before.
    setErrors({});
  }

  async function assemble(
    details: ContractDetails,
    photos: { docs: DocumentImages; condition: CapturedDocument[] },
    contractNumber: string,
    issuedAt: Date
  ): Promise<Blob> {
    // pdf-lib is ~250 kB and is only needed once, at submit. Loading it here
    // keeps it off the critical path for a form opened on mobile data.
    const { buildContractPdf } = await import("@/lib/rental/contractPdf");

    const bytes = await buildContractPdf({
      details,
      vehicle: vehicle!,
      contractNumber,
      issuedAt,
      language,
      company,
      // One or the other. A returning customer's documents stay on the server
      // and the contract names them instead, so nothing here has to fetch a
      // passport scan into the browser to put it back where it came from.
      ...(onFile
        ? {
            documentsOnFile: {
              contractNumber: onFile.contractNumber,
              signedAt: onFile.signedAt,
              // DD.MM.YYYY, matching how every other date on the contract
              // reads. The reference page prints this string as given.
              checkedAt: toTypedDate(issuedAt.toISOString().slice(0, 10)),
            },
          }
        : {
            portraitPhoto: await toUint8Array(photos.docs.portrait!.blob),
            idFrontPhoto: await toUint8Array(photos.docs.idFront!.blob),
            idBackPhoto: await toUint8Array(photos.docs.idBack!.blob),
            licenceFrontPhoto: await toUint8Array(
              photos.docs.licenceFront!.blob
            ),
            licenceBackPhoto: await toUint8Array(photos.docs.licenceBack!.blob),
          }),
      conditionPhotos: await Promise.all(
        photos.condition.map((photo) => toUint8Array(photo.blob))
      ),
      signaturePng: dataUrlToBytes(signature!),
    });
    return new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
  }

  async function submit() {
    // Documents are required unless they are being carried forward, in which
    // case the attestation stands in their place.
    const documentsReady = onFile
      ? identityChecked
      : DOCUMENT_SLOTS.every((slot) => documents[slot.key]);
    if (!validateStep(TOTAL_STEPS) || !vehicle || !signature || !documentsReady) {
      return;
    }

    const parsed = contractDetailsSchema.safeParse({
      vehicleId: form.vehicleId,
      // Null if unreadable; the schema refuses it with the mileage message.
      mileageKm: parseMileageKm(form.mileageKm),
      fuelLevel: form.fuelLevel,
      existingDamage: form.existingDamage,
      terms: toRentalTerms(terms),
      lastName: form.lastName,
      firstName: form.firstName,
      // The field holds DD.MM.YYYY; the schema and the PDF work in ISO.
      birthDate: parseTypedDate(form.birthDate) ?? "",
      street: form.street,
      postalCode: form.postalCode,
      city: form.city,
      country: form.country,
      mobile: form.mobile,
      email: form.email,
      gtcAccepted: gtcAccepted as true,
      gtcVersion: GTC_DATE,
      // The version read, not the interface language.
      gtcLanguage,
      acceptedAt: acceptedAt ?? new Date().toISOString(),
      // No fallback, unlike acceptedAt: an unticked box must fail the schema.
      truthfulInfoConfirmedAt: confirmedAt.truthfulInfoConfirmedAt ?? "",
      deceptionNoticeConfirmedAt: confirmedAt.deceptionNoticeConfirmedAt ?? "",
      place: form.place,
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
        (field) => stepOfField(field) ?? TOTAL_STEPS
      );
      setStep(Math.min(...steps));
      showFirstError();
      return;
    }

    setStatus({ kind: "building" });

    try {
      const contractNumber = buildContractNumber(vehicle.plate);
      const issuedAt = new Date();
      let condition = conditionPhotos.filter(Boolean) as CapturedDocument[];

      let docs = documents;

      let pdf = await assemble(
        parsed.data,
        { docs, condition },
        contractNumber,
        issuedAt
      );

      // One retry at lower quality before giving up. Six photos of a phone
      // camera's output vary enough that a first pass can still land over the
      // request limit — and with front and back of both documents there are
      // now twice as many as before. Uploaded PDFs pass through `recompress`
      // unchanged; their size is capped at selection time instead.
      if (pdf.size > SOFT_LIMIT) {
        const harder = { maxEdge: 1200, quality: 0.55 };

        // Nothing to shrink on the reuse path: the document slots are empty and
        // the reference page is text.
        if (!onFile) {
          const shrunkDocuments = await Promise.all(
            DOCUMENT_SLOTS.map(async (slot) => [
              slot.key,
              await recompress(documents[slot.key]!, harder),
            ] as const)
          );
          docs = Object.fromEntries(shrunkDocuments) as DocumentImages;
          setDocuments(docs);
        }

        condition = await Promise.all(
          condition.map((photo) => recompress(photo, harder))
        );

        setDocuments(docs);
        setConditionPhotos(condition.length ? condition : [null]);

        pdf = await assemble(
          parsed.data,
          { docs, condition },
          contractNumber,
          issuedAt
        );
      }

      const fileName = `${contractNumber}.pdf`;
      const url = URL.createObjectURL(pdf);
      setResult({ url, fileName, contractNumber });

      if (pdf.size > HARD_LIMIT) {
        setErrors({ form: L.errors.tooLarge });
        setStatus({ kind: "done", outcome: "failed" });
        return;
      }

      setStatus({ kind: "sending" });

      const body = new FormData();
      body.append("pdf", pdf, fileName);
      body.append(
        "meta",
        JSON.stringify({
          contractNumber,
          customerName: `${parsed.data.firstName} ${parsed.data.lastName}`,
          customerEmail: parsed.data.email,
          vehicleLabel: vehicle.model,
          plate: vehicle.plate,
          mileageKm: parsed.data.mileageKm,
          language,
          details: parsed.data,
          // Permission to carry the documents forward, and the claim that
          // justifies it. The server re-checks both.
          reuseToken: onFile?.reuseToken,
          identityChecked: onFile ? identityChecked : undefined,
        })
      );

      // The images again, loose. They are already inside the PDF, but a PDF is
      // not something to look one up from — the Phase 4 return wizard compares
      // against these, so they need their own keys.
      // Skipped entirely when reusing: the server copies them from the earlier
      // contract server-side, so they never make the round trip.
      if (!onFile) {
        for (const slot of DOCUMENT_SLOTS) {
          body.append(`asset:${SLOT_TO_KIND[slot.key]}`, docs[slot.key]!.blob);
        }
      }
      for (const photo of condition) {
        body.append("asset:CONDITION_PHOTO", photo.blob);
      }
      body.append(
        "asset:SIGNATURE",
        new Blob([dataUrlToBytes(signature) as unknown as BlobPart], {
          type: "image/png",
        })
      );
      // Honeypot: a real customer never fills a field they cannot see.
      body.append("company", "");

      // Trailing slash is deliberate: `trailingSlash: true` in next.config.ts
      // 308-redirects the unslashed path, and fetch would re-upload the whole
      // multi-megabyte body to follow it.
      const response = await fetch(withCompanyParam("/api/rental-contract/", companySlug), {
        method: "POST",
        body,
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          delivered?: "both" | "office" | "none";
        };
        setStatus({
          kind: "done",
          outcome:
            payload.delivered === "both"
              ? "both"
              : payload.delivered === "office"
                ? "office"
                : "stored",
        });
        return;
      }

      const payload = await response.json().catch(() => ({}));
      setStatus({
        kind: "done",
        outcome:
          payload?.code === "mail-not-configured" ||
          payload?.code === "not-recorded" ||
          payload?.code === "not-configured"
            ? "offline"
            : "failed",
      });
    } catch (error) {
      console.error("Contract submission failed", error);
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
        await navigator.share({ files: [file], title: result.contractNumber });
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
        ? L.result.successTitle
        : outcome === "office"
        ? L.result.partialTitle
        : outcome === "stored"
        ? L.result.storedTitle
        : outcome === "offline"
        ? L.result.offlineTitle
        : L.errors.sendFailed;

    const body =
      outcome === "both"
        ? L.result.successBody
        : outcome === "office"
        ? L.result.partialBody
        : outcome === "stored"
        ? L.result.storedBody
        : outcome === "offline"
        ? L.result.offlineBody
        : (errors.form ?? L.result.offlineBody);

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
              {L.result.contractNumber}:{" "}
              <span className="font-mono font-medium text-slate-800">
                {result.contractNumber}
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

            {/* Payment sits below a rule rather than in the row above, because
                it leaves the site. Keeping it out of the Download/Share group
                stops a customer tapping it expecting their contract.
                Shown on every outcome: the rental is owed whether or not the
                email got through. */}
            {(company.paymentUrl || company.twintUrl) && (
            <div className="mt-7 border-t border-slate-100 pt-6">
              <p className="text-sm text-slate-600">{payHintFor(language, L.result, company)}</p>

              {payChoiceOpen ? (
                /* The method choice appears in place of the button rather than
                   in a dialog: two options do not warrant a modal, and staying
                   inline keeps the download and share actions in view. */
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
  const shown = sectionsOf(step);
  const sectionClass = (section: PickupSection, base: string) =>
    shown[0] === section ? base : `${base} ${SECTION_BREAK}`;

  return (
    <section className="bg-gradient-to-b from-slate-50 to-white py-12 sm:py-16">
      <div className="container mx-auto max-w-2xl px-4">
        <header className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {L.pageTitle}
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            {L.pageIntro}
          </p>
        </header>

        <StepIndicator
          currentStep={step}
          totalSteps={TOTAL_STEPS}
          labels={[L.steps.vehicle, L.steps.renter]}
        />

        <div
          ref={formRef}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
        >
          {shown.includes("vehicle") && (
            <div className={sectionClass("vehicle", "space-y-5")}>
              <h2 className="text-lg font-semibold text-slate-900">
                {L.vehicle.heading}
              </h2>

              {/* Nothing free. The picker is replaced rather than shown
                  empty: an open select with no options tells a customer
                  standing at the desk nothing about what to do next. */}
              {noCarsAvailable && companySlug ? (
                // The waiting list is ZURIAUTO's; a partner's renter asks its office.
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                  {noCarForPartner(language, company.brandName)}
                </p>
              ) : noCarsAvailable ? (
                <AvailabilityNotice L={L} language={language} />
              ) : (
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
              )}

              {vehicle && (
                <dl className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-500">{L.vehicle.plate}</dt>
                    <dd className="font-medium text-slate-900">
                      {vehicle.plate}
                    </dd>
                  </div>
                  {/* Hidden when unknown, matching the PDF: an empty chassis
                      row looks like a fault rather than missing reference
                      data. */}
                  {vehicle.vin && (
                    <div>
                      <dt className="text-slate-500">{L.vehicle.vin}</dt>
                      <dd className="font-medium text-slate-900">
                        {vehicle.vin}
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              <Field
                label={L.vehicle.mileage}
                hint={
                  lastMileageKm !== undefined &&
                  form.mileageKm === String(lastMileageKm)
                    ? L.vehicle.mileageFilledHint
                    : L.vehicle.mileageHint
                }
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

              <Field label={L.vehicle.fuel} required>
                {/* Five positions, low to high, mirroring the dashboard gauge.
                    Tighter gap and smaller text than the four-way version so
                    "Leer" and "Voll" still fit on a narrow phone. */}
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

              <Field label={L.vehicle.damage} hint={L.vehicle.damageHint}>
                <Textarea
                  value={form.existingDamage}
                  onChange={(e) => set("existingDamage", e.target.value)}
                  placeholder={L.vehicle.damageNone}
                  rows={3}
                />
              </Field>

              <div className="space-y-3">
                <span className="block text-sm font-medium text-slate-700">
                  {L.vehicle.conditionPhotos}
                </span>
                <p className="-mt-2 text-xs text-slate-500">
                  {L.vehicle.conditionPhotosHint}
                </p>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {conditionPhotos.map((photo, index) => (
                    <PhotoCapture
                      key={index}
                      label={`${L.pdf.conditionPhoto} ${index + 1}`}
                      language={language}
                      value={photo}
                      onChange={(image) => {
                        setConditionPhotos((prev) => {
                          const next = [...prev];
                          next[index] = image;
                          const filled = next.filter(Boolean).length;
                          if (
                            image &&
                            filled === next.length &&
                            next.length < MAX_CONDITION_PHOTOS
                          ) {
                            next.push(null);
                          }
                          return next;
                        });
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {shown.includes("terms") && (
            <div className={sectionClass("terms", "")}>
              <RentalTermsStep
                value={terms}
                onChange={changeTerms}
                errors={errors}
                L={L}
              />
            </div>
          )}

          {shown.includes("details") && (
            <div className={sectionClass("details", "space-y-5")}>
              <h2 className="text-lg font-semibold text-slate-900">
                {L.details.heading}
              </h2>

              {/* The number genuinely leads the step now.
                  It used to sit below the name, the birth date and the
                  address, which made the whole feature pointless in practice:
                  by the time the operator reached it they had already typed
                  everything it would have filled in, and pressing Check only
                  overwrote their own work. Identification comes first, and
                  the rest of the form is what it fills.

                  The label spans the row rather than the input alone, so the
                  button sits on the same baseline. It was `mt-7` on an `h-10`
                  button beside an `h-9` input — two hand-tuned numbers that
                  never quite matched, and visibly did not. */}
              <Field label={L.details.mobile} error={errors.mobile} required>
                <div className="flex items-center gap-2">
                  <Input
                    type="tel"
                    value={form.mobile}
                    onChange={(e) => {
                      set("mobile", e.target.value);
                      // A changed number invalidates whatever the last one
                      // found, including permission to reuse its documents.
                      setOnFile(null);
                      setIdentityChecked(false);
                      setCandidates(null);
                      setLookupState("idle");
                    }}
                    placeholder="+41 79 222 22 22"
                    autoComplete="tel"
                  />
                  <button
                    type="button"
                    onClick={checkPhone}
                    disabled={lookupState === "checking" || !form.mobile.trim()}
                    className="h-9 shrink-0 rounded-md border border-slate-300 bg-white px-4 text-sm whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                  >
                    {lookupState === "checking"
                      ? L.details.lookupChecking
                      : L.details.lookup}
                  </button>
                </div>
              </Field>

              <p className="-mt-2 text-xs text-slate-500">
                {L.details.lookupLead}
              </p>

              {/* No "documents on file" note here: the documents section
                  further down this step says it, beside the check it needs. */}
              {lookupState === "none" && (
                <p className="text-sm text-slate-500">{L.details.lookupNone}</p>
              )}
              {lookupState === "failed" && (
                <p className="text-sm text-amber-700">
                  {L.details.lookupFailed}
                </p>
              )}
              {/* Separated from "failed", because the two call for opposite
                  things from whoever is holding the phone: one means type it
                  in yourself, the other means wait a moment and press again.
                  Told they had failed, the office would retype a customer
                  they could have had in one press. */}
              {lookupState === "busy" && (
                <p className="text-sm text-amber-700">
                  {L.details.lookupBusy}
                </p>
              )}

              {candidates && (
                <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <p className="text-sm text-slate-700">
                    {L.details.lookupPick}
                  </p>
                  {candidates.map((match) => (
                    <button
                      key={match.email}
                      type="button"
                      onClick={() => applyMatch(match)}
                      className="block w-full rounded-md border border-slate-200 px-3 py-2 text-left text-sm transition-colors hover:bg-slate-50"
                    >
                      {match.firstName} {match.lastName} ·{" "}
                      {toTypedDate(match.birthDate)}
                    </button>
                  ))}
                </div>
              )}

              {/* Second, under the number, at the lessor's request of
                  16.10.2026: the two ways to reach the renter belong together,
                  and the contract and every reminder go to this address. Below
                  the lookup rather than between the number and its hint, which
                  explains the Check button beside the number. */}
              <Field
                label={L.details.email}
                hint={L.details.emailHint}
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={L.details.lastName} error={errors.lastName} required>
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
                label={L.details.birthDate}
                hint={L.details.birthDateHint}
                error={errors.birthDate}
                required
              >
                {/* Both routes to the same value. Typing is primary — eight
                    digits beats scrolling a calendar back five decades for a
                    birth year — with the platform picker a tap away for
                    anyone who would rather not type. */}
                <div className="flex items-center gap-2">
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={form.birthDate}
                    onChange={(e) =>
                      set("birthDate", formatDateInput(e.target.value))
                    }
                    placeholder={L.details.birthDatePlaceholder}
                    maxLength={10}
                    autoComplete="bday"
                    className="min-w-0 flex-1"
                  />

                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={openBirthDatePicker}
                      aria-label={L.details.birthDatePick}
                      title={L.details.birthDatePick}
                      // w-11 is 44px — a comfortable touch target next to a
                      // 40px-tall field, rather than a 40px one that gets
                      // mistapped on a phone.
                      className="flex h-10 w-11 items-center justify-center rounded-md border border-input bg-white text-slate-500 transition-colors hover:bg-slate-50 active:bg-slate-100"
                    >
                      <CalendarDays className="h-4 w-4" />
                    </button>

                    {/* The native control, rendered but invisible behind the
                        button. It cannot be `display: none` — showPicker()
                        throws on an element that is not rendered — and
                        pointer-events-none stops the transparent field
                        swallowing the tap, which on desktop would focus an
                        invisible input instead of opening the calendar.
                        tabIndex -1 keeps it out of the tab order so keyboard
                        users meet one date field, not two. */}
                    <input
                      ref={birthDatePickerRef}
                      type="date"
                      tabIndex={-1}
                      aria-hidden="true"
                      value={parseTypedDate(form.birthDate) ?? ""}
                      min={birthDateBounds?.min}
                      max={birthDateBounds?.max}
                      onChange={(e) =>
                        set("birthDate", toTypedDate(e.target.value))
                      }
                      className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                    />
                  </div>
                </div>
              </Field>

              <Field label={L.details.street} error={errors.street} required>
                <Input
                  value={form.street}
                  onChange={(e) => set("street", e.target.value)}
                  autoComplete="street-address"
                />
              </Field>

              <div className="grid grid-cols-3 gap-4">
                <Field
                  label={L.details.postalCode}
                  error={errors.postalCode}
                  required
                >
                  <Input
                    value={form.postalCode}
                    onChange={(e) => set("postalCode", e.target.value)}
                    autoComplete="postal-code"
                    inputMode="numeric"
                  />
                </Field>

                <div className="col-span-2">
                  <Field label={L.details.city} error={errors.city} required>
                    <Input
                      value={form.city}
                      onChange={(e) => set("city", e.target.value)}
                      autoComplete="address-level2"
                    />
                  </Field>
                </div>
              </div>

              <Field label={L.details.country} error={errors.country} required>
                <select
                  value={form.country}
                  onChange={(e) => set("country", e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
                >
                  {COUNTRIES.map((name, index) => (
                    <option
                      key={name}
                      value={name}
                      // A rule after the priority block, so Switzerland and its
                      // neighbours read as a shortlist rather than a jumbled
                      // alphabet.
                      className={
                        index === PRIORITY_COUNT
                          ? "border-t border-slate-200"
                          : undefined
                      }
                    >
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          {shown.includes("documents") && (
            <div className={sectionClass("documents", "space-y-5")}>
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {L.documents.heading}
                </h2>
                {!onFile && (
                  <p className="mt-1 text-sm text-slate-500">
                    {L.documents.intro}
                  </p>
                )}
              </div>

              {onFile ? (
                <div className="space-y-3 rounded-lg bg-slate-50 p-4">
                  <p className="text-sm text-slate-700">
                    {L.documents.onFile
                      .replace("{contract}", onFile.contractNumber)
                      .replace("{signed}", onFile.signedAt)}
                  </p>

                  {/* The claim that turns an old scan into a check performed
                      today. Required here and re-checked on the server. */}
                  <label className="flex items-start gap-2 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={identityChecked}
                      onChange={(e) => {
                        setIdentityChecked(e.target.checked);
                        setErrors((prev) => ({ ...prev, identityChecked: "" }));
                      }}
                      className="mt-1"
                    />
                    <span>{L.documents.onFileAttest}</span>
                  </label>
                  {errors.identityChecked && (
                    <p role="alert" className="text-sm text-red-600">
                      {errors.identityChecked}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setOnFile(null);
                      setIdentityChecked(false);
                    }}
                    className="text-sm text-slate-600 underline"
                  >
                    {L.documents.onFileFresh}
                  </button>
                </div>
              ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {DOCUMENT_SLOTS.map((slot) => (
                  <div
                    key={slot.key}
                    // The portrait spans the row: it is the odd one out among
                    // four document sides, and pairing it with an ID side in a
                    // two-column grid reads as though they belong together.
                    className={
                      slot.key === "portrait" ? "sm:col-span-2" : undefined
                    }
                  >
                    <PhotoCapture
                      label={L.documents[slot.label]}
                      language={language}
                      facing={"facing" in slot ? slot.facing : "environment"}
                      allowPdf={"pdf" in slot && slot.pdf}
                      value={documents[slot.key]}
                      onChange={(image) => {
                        setDocuments((prev) => ({ ...prev, [slot.key]: image }));
                        setErrors((prev) => ({ ...prev, [slot.key]: "" }));
                      }}
                      required
                      error={errors[slot.key] || undefined}
                    />
                    {slot.key === "portrait" && (
                      <p className="mt-1.5 text-xs text-slate-500">
                        {L.documents.portraitHint}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              )}
            </div>
          )}

          {shown.includes("sign") && (
            <div className={sectionClass("sign", "space-y-6")}>
              <GtcAcceptance
                language={language}
                gtcLanguage={gtcLanguage}
                onGtcLanguageChange={setGtcLanguage}
                accepted={gtcAccepted}
                onAcceptedChange={acceptGtc}
                confirmed={{
                  truthfulInfoConfirmedAt: !!confirmedAt.truthfulInfoConfirmedAt,
                  deceptionNoticeConfirmedAt:
                    !!confirmedAt.deceptionNoticeConfirmedAt,
                }}
                onConfirmedChange={confirmArticle}
                error={errors.gtc}
                confirmError={
                  errors.confirm ||
                  errors.truthfulInfoConfirmedAt ||
                  errors.deceptionNoticeConfirmedAt
                }
              />

              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-slate-900">
                  {L.signature.heading}
                </h3>
                <SignaturePad
                  language={language}
                  disabled={!gtcAccepted || !allConfirmed}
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

              {/* Three separate cells rather than a place field with the
                  timestamp squeezed into an auto-sized box beside it. Each
                  part of "Ort, Datum, Uhrzeit" gets its own labelled column,
                  which is both roomier and clearer about which value is which. */}
              <div className="space-y-2">
                <Label className="text-slate-700">{L.signature.place}</Label>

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

                  {/* Read-only: the authoritative timestamp is taken at submit,
                      so letting anyone edit it here would be misleading.
                      Values render only after mount — formatting on the server
                      would produce a different clock and hydration would
                      complain. */}
                  <Stamp
                    caption={L.signature.dateOnly}
                    icon={<CalendarDays className="h-4 w-4 text-slate-400" />}
                    value={now ? formatDatePart(now) : "—"}
                  />
                  <Stamp
                    caption={L.signature.timeOnly}
                    icon={<Clock className="h-4 w-4 text-slate-400" />}
                    value={now ? formatTimePart(now) : "—"}
                  />
                </div>

                <p className="text-xs text-slate-500">
                  {L.signature.stampedNote}
                </p>
              </div>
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
                /**
                 * Disabled on step 1 when there is nothing to hire.
                 *
                 * Without this the button is silently dead: the step cannot
                 * validate without a car, and the error it would raise belongs
                 * to a field that has been replaced by the waiting-list notice
                 * — so there is nowhere on screen for it to appear. A button
                 * that visibly cannot be pressed is the honest version of a
                 * button that does nothing.
                 */
                disabled={step === 1 && noCarsAvailable}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-900 disabled:opacity-40"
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
                  : L.submit.button}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** A read-only value cell, for figures the form records rather than collects. */
function Stamp({
  caption,
  icon,
  value,
}: {
  caption: string;
  icon: React.ReactNode;
  value: string;
}) {
  return (
    <div className="space-y-1">
      <span className="block text-xs text-slate-500">{caption}</span>
      <div
        className="flex h-10 items-center justify-center gap-2 rounded-md border border-input bg-slate-50 px-3"
        aria-label={caption}
      >
        {icon}
        <span className="text-sm tabular-nums text-slate-700">{value}</span>
      </div>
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
