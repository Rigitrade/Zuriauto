"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Pencil, Plus, Power } from "lucide-react";
import { RowMenu, RowMenuItem, RowMenuSeparator } from "@/components/admin/parts/RowMenu";
import { PasswordInput } from "@/components/admin/parts/PasswordInput";
import { Panel } from "@/components/admin/parts/Panel";
import { day } from "@/components/admin/format";
import { messageForCode, type AdminLabels } from "@/lib/admin/labels";
import { isValidCompanySlug, suggestSlug } from "@/lib/company/slug";
import { EMAIL, normaliseUid, suggestUsername, uidProblem, usernameProblem } from "@/lib/admin/partners";
import { FormError } from "@/components/admin/parts/FormError";
import { Dialog } from "@/components/admin/parts/Dialog";

/**
 * Partner companies in Konten, for ZURIAUTO's owner only (15.11.2026). The
 * server refuses everyone else (`/api/admin/partners` answers 403); this only
 * keeps the controls off their screen.
 */

export interface PartnerRow {
  id: string;
  name: string;
  /** What its renters see; its owner can change it under Firma. */
  brandName: string | null;
  slug: string | null;
  legalName: string | null;
  /** Swiss company number, CHE-123.456.789 (06.12.2026); null for partners created before. */
  uid: string | null;
  officeEmail: string | null;
  createdAt: string;
  owners: { username: string; displayName: string }[];
  cars: number;
  /** Running rentals, for the warning before switching it off (phase D). */
  activeRentals: number;
  /** Switched off by ZURIAUTO (phase D). */
  disabled: boolean;
}

const INPUT =
  "h-10 rounded-md border border-[var(--admin-rule-strong)] bg-[var(--admin-surface)] px-3 text-sm outline-none focus-visible:border-[var(--admin-accent)] focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]/20";

/**
 * A field with a problem: red border, so the eye lands on it before reading.
 * A whole class string of its own rather than INPUT plus overrides: two border
 * colours on one element are decided by the stylesheet's order, not the class
 * order, and the grey one won (06.12.2026).
 */
const INPUT_ERROR =
  "h-10 rounded-md border border-[var(--admin-crit)] bg-[var(--admin-surface)] px-3 text-sm outline-none focus-visible:border-[var(--admin-crit)] focus-visible:ring-2 focus-visible:ring-[var(--admin-crit)]/20";

const inputClass = (error?: string, extra = "") => `${error ? INPUT_ERROR : INPUT} ${extra}`.trim();

const EMPTY = {
  brandName: "",
  legalName: "",
  uid: "",
  slug: "",
  officeEmail: "",
  owner: { displayName: "", username: "", password: "" },
};

type PartnerDraft = typeof EMPTY;

/** The form's fields, named as the server names them in an "invalid" answer. */
type FieldKey =
  | "brandName"
  | "legalName"
  | "uid"
  | "slug"
  | "officeEmail"
  | "owner.displayName"
  | "owner.username"
  | "owner.password";

type FieldErrors = Partial<Record<FieldKey, string>>;

/** In screen order: the first one with a problem gets the cursor. */
const FIELD_ORDER: FieldKey[] = [
  "brandName",
  "legalName",
  "uid",
  "slug",
  "officeEmail",
  "owner.displayName",
  "owner.username",
  "owner.password",
];

const fieldId = (key: FieldKey) => `partner-${key.replace(".", "-")}`;

/** The short name's own pattern, to tell a badly written one from one the site keeps for itself. */
const SLUG_SHAPE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

function Field(props: {
  label: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  /** Shown under the message, e.g. a valid username to take instead. */
  after?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={props.htmlFor} className="text-xs text-[var(--admin-muted)]">
        {props.label}
      </label>
      {props.children}
      {props.error ? (
        <span id={props.htmlFor ? `${props.htmlFor}-error` : undefined} className="text-xs font-medium text-[var(--admin-crit)]">
          {props.error}
        </span>
      ) : (
        props.hint && <span className="text-xs text-[var(--admin-faint)]">{props.hint}</span>
      )}
      {props.after}
    </div>
  );
}

/** The message by a username, saying what is wrong rather than repeating the rule. */
function usernameMessage(L: AdminLabels, value: string): string | undefined {
  const P = L.partners;
  switch (usernameProblem(value)) {
    case "empty":
      return P.errRequired;
    case "space":
      return P.errUsernameSpace;
    case "characters":
      return P.errUsernameChars;
    case "length":
      return P.errUsernameLength;
    default:
      return undefined;
  }
}

function uidMessage(L: AdminLabels, value: string): string | undefined {
  const P = L.partners;
  switch (uidProblem(value)) {
    case "empty":
      return P.errRequired;
    case "format":
      return P.errUidFormat;
    case "checkDigit":
      return P.errUidCheck;
    default:
      return undefined;
  }
}

function slugMessage(L: AdminLabels, value: string): string | undefined {
  const slug = value.trim().toLowerCase();
  if (!slug) return L.partners.errRequired;
  if (isValidCompanySlug(slug)) return undefined;
  // Well formed but one the site uses itself ("admin", "pickup"…): taken, as far as anyone is concerned.
  return SLUG_SHAPE.test(slug) ? L.partners.slugTaken : L.partners.errSlug;
}

function emailMessage(L: AdminLabels, value: string): string | undefined {
  const email = value.trim();
  if (!email) return L.partners.errRequired;
  return EMAIL.test(email) ? undefined : L.partners.errEmail;
}

/** The same rules the server applies (lib/admin/partners.ts), checked before sending. */
function checkDraft(L: AdminLabels, draft: PartnerDraft): FieldErrors {
  const P = L.partners;
  const errors: FieldErrors = {
    brandName: draft.brandName.trim() ? undefined : P.errRequired,
    legalName: draft.legalName.trim() ? undefined : P.errRequired,
    uid: uidMessage(L, draft.uid),
    slug: slugMessage(L, draft.slug),
    officeEmail: emailMessage(L, draft.officeEmail),
    "owner.displayName": draft.owner.displayName.trim() ? undefined : P.errRequired,
    "owner.username": usernameMessage(L, draft.owner.username),
    "owner.password": draft.owner.password.length >= 10 ? undefined : L.accounts.passwordTooShort,
  };
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message)) as FieldErrors;
}

/** The server named fields as invalid: say for each what it most likely wants. */
function serverFieldErrors(L: AdminLabels, draft: PartnerDraft, fields: string[]): FieldErrors {
  const P = L.partners;
  const errors: FieldErrors = {};
  for (const field of fields) {
    const key = field as FieldKey;
    if (!FIELD_ORDER.includes(key)) continue;
    errors[key] =
      key === "uid"
        ? (uidMessage(L, draft.uid) ?? P.errUidFormat)
        : key === "slug"
          ? (slugMessage(L, draft.slug) ?? P.errSlug)
          : key === "officeEmail"
            ? (emailMessage(L, draft.officeEmail) ?? P.errEmail)
            : key === "owner.username"
              ? (usernameMessage(L, draft.owner.username) ?? L.accounts.usernameInvalid)
              : key === "owner.password"
                ? L.accounts.passwordTooShort
                : P.errRequired;
  }
  return errors;
}

/** The minimum a partner needs; its owner fills in the rest under Firma. */
export function PartnerForm(props: {
  L: AdminLabels;
  onCreated: (message: string) => void;
  /** Shown inside the form, by the button; the page banner is hidden
   *  behind the open dialog. */
  error: string;
  onError: (message: string) => void;
}) {
  const { L } = props;
  const P = L.partners;
  const [draft, setDraft] = useState(EMPTY);
  // The short name follows the brand name, and the username the owner's name,
  // until somebody edits them by hand.
  const [slugTouched, setSlugTouched] = useState(false);
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const fieldLabels: Record<FieldKey, string> = {
    brandName: P.brandName,
    legalName: P.legalName,
    uid: P.uid,
    slug: P.slug,
    officeEmail: P.officeEmail,
    "owner.displayName": L.accounts.displayName,
    "owner.username": L.accounts.username,
    "owner.password": L.accounts.newPassword,
  };

  /** Marks the fields, says which ones by the button, and puts the cursor in the first. */
  function showErrors(next: FieldErrors) {
    setErrors(next);
    const keys = FIELD_ORDER.filter((key) => next[key]);
    if (keys.length === 0) return;
    props.onError(P.errSummary.replace("{fields}", keys.map((key) => fieldLabels[key]).join(", ")));
    requestAnimationFrame(() => document.getElementById(fieldId(keys[0]))?.focus());
  }

  /** Editing a field clears its own message; the others stay until the next try. */
  function clear(key: FieldKey) {
    if (!errors[key]) return;
    const rest = { ...errors };
    delete rest[key];
    setErrors(rest);
    if (Object.keys(rest).length === 0) props.onError("");
  }

  const a11y = (key: FieldKey) => ({
    id: fieldId(key),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${fieldId(key)}-error` : undefined,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    props.onError("");
    const found = checkDraft(L, draft);
    if (Object.keys(found).length > 0) return showErrors(found);
    setErrors({});

    setBusy(true);
    try {
      const response = await fetch("/api/admin/partners/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (result.code === "invalid" && Array.isArray(result.fields)) {
          const named = serverFieldErrors(L, draft, result.fields);
          if (Object.keys(named).length > 0) return showErrors(named);
          return props.onError(P.checkFields.replace("{fields}", result.fields.join(", ")));
        }
        if (result.code === "slug-taken") return showErrors({ slug: P.slugTaken });
        if (result.code === "username-taken") return showErrors({ "owner.username": L.accounts.usernameTaken });
        return props.onError(messageForCode(L, result.code));
      }
      setDraft(EMPTY);
      setSlugTouched(false);
      setUsernameTouched(false);
      props.onCreated(
        P.created.replace("{name}", result.partner.name).replace("{username}", result.owner.username)
      );
    } finally {
      setBusy(false);
    }
  }

  // A valid username to offer when the one typed is refused.
  const suggestion = suggestUsername(draft.owner.displayName || draft.owner.username);
  const offerSuggestion =
    Boolean(errors["owner.username"]) && usernameProblem(suggestion) === null && suggestion !== draft.owner.username;

  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--admin-faint)]">{P.sectionCompany}</p>
      <Field label={P.brandName} error={errors.brandName} htmlFor={fieldId("brandName")}>
        <input
          {...a11y("brandName")}
          required
          value={draft.brandName}
          onChange={(e) => {
            clear("brandName");
            if (!slugTouched) clear("slug");
            setDraft({
              ...draft,
              brandName: e.target.value,
              slug: slugTouched ? draft.slug : suggestSlug(e.target.value),
            });
          }}
          className={inputClass(errors.brandName)}
        />
      </Field>
      <Field label={P.legalName} error={errors.legalName} htmlFor={fieldId("legalName")}>
        <input
          {...a11y("legalName")}
          required
          value={draft.legalName}
          onChange={(e) => {
            clear("legalName");
            setDraft({ ...draft, legalName: e.target.value });
          }}
          className={inputClass(errors.legalName)}
        />
      </Field>
      <Field label={P.uid} hint={P.uidHint} error={errors.uid} htmlFor={fieldId("uid")}>
        <input
          {...a11y("uid")}
          required
          value={draft.uid}
          placeholder="CHE-123.456.789"
          onChange={(e) => {
            clear("uid");
            setDraft({ ...draft, uid: e.target.value });
          }}
          // Shown in the register's spelling once it is a UID, however it was typed.
          onBlur={() => setDraft((d) => ({ ...d, uid: normaliseUid(d.uid) ?? d.uid }))}
          autoCapitalize="characters"
          spellCheck={false}
          className={inputClass(errors.uid, "font-mono")}
        />
      </Field>
      <Field label={P.slug} hint={P.slugHint} error={errors.slug} htmlFor={fieldId("slug")}>
        <input
          {...a11y("slug")}
          required
          value={draft.slug}
          onChange={(e) => {
            setSlugTouched(true);
            clear("slug");
            setDraft({ ...draft, slug: e.target.value });
          }}
          autoCapitalize="none"
          spellCheck={false}
          className={inputClass(errors.slug, "font-mono")}
        />
      </Field>
      <Field label={P.officeEmail} hint={P.officeEmailHint} error={errors.officeEmail} htmlFor={fieldId("officeEmail")}>
        <input
          {...a11y("officeEmail")}
          required
          type="email"
          value={draft.officeEmail}
          onChange={(e) => {
            clear("officeEmail");
            setDraft({ ...draft, officeEmail: e.target.value });
          }}
          className={inputClass(errors.officeEmail)}
        />
      </Field>

      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[var(--admin-faint)]">{P.sectionOwner}</p>
      <Field label={L.accounts.displayName} error={errors["owner.displayName"]} htmlFor={fieldId("owner.displayName")}>
        <input
          {...a11y("owner.displayName")}
          required
          value={draft.owner.displayName}
          onChange={(e) => {
            clear("owner.displayName");
            if (!usernameTouched) clear("owner.username");
            setDraft({
              ...draft,
              owner: {
                ...draft.owner,
                displayName: e.target.value,
                username: usernameTouched ? draft.owner.username : suggestUsername(e.target.value),
              },
            });
          }}
          className={inputClass(errors["owner.displayName"])}
        />
      </Field>
      <Field
        label={L.accounts.username}
        hint={L.accounts.usernameInvalid}
        error={errors["owner.username"]}
        htmlFor={fieldId("owner.username")}
        after={
          offerSuggestion && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--admin-muted)]">
              {P.usernameSuggest} <code className="font-mono text-[var(--admin-ink)]">{suggestion}</code>
              <button
                type="button"
                onClick={() => {
                  setUsernameTouched(true);
                  clear("owner.username");
                  setDraft({ ...draft, owner: { ...draft.owner, username: suggestion } });
                }}
                className="font-medium text-[var(--admin-accent)] hover:underline"
              >
                {P.useSuggestion}
              </button>
            </span>
          )
        }
      >
        <input
          {...a11y("owner.username")}
          required
          value={draft.owner.username}
          onChange={(e) => {
            setUsernameTouched(true);
            clear("owner.username");
            // Sign-in names are lower case (lib/admin/users.ts); show it that way as it is typed.
            setDraft({ ...draft, owner: { ...draft.owner, username: e.target.value.toLowerCase() } });
          }}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          className={inputClass(errors["owner.username"], "font-mono")}
        />
      </Field>
      <Field label={L.accounts.newPassword} error={errors["owner.password"]} htmlFor={fieldId("owner.password")}>
        <PasswordInput
          id={fieldId("owner.password")}
          value={draft.owner.password}
          onChange={(password) => {
            clear("owner.password");
            setDraft({ ...draft, owner: { ...draft.owner, password } });
          }}
          L={L}
          placeholder={L.accounts.passwordTooShort}
        />
      </Field>

      <p className="rounded-md bg-[var(--admin-sunk)] px-3 py-2 text-xs text-[var(--admin-muted)]">{P.restHint}</p>
      <FormError message={props.error} />
      <button
        type="submit"
        disabled={busy}
        className="mt-1 h-10 rounded-md bg-[var(--admin-accent)] px-3 text-sm font-medium text-[var(--admin-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {P.create}
      </button>
    </form>
  );
}

/** The partners already created. Loads its own list. */
export function usePartners(enabled: boolean) {
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const load = useCallback(async () => {
    if (!enabled) return;
    const response = await fetch("/api/admin/partners/");
    if (response.ok) setPartners((await response.json()).partners);
  }, [enabled]);
  useEffect(() => {
    void load();
  }, [load]);
  return { partners, reload: load };
}

const ROW_BUTTON =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-[var(--admin-rule-strong)] px-2.5 text-xs font-medium transition-colors hover:bg-[var(--admin-sunk)] disabled:opacity-50";

async function patchPartner(id: string, body: Record<string, unknown>) {
  const response = await fetch(`/api/admin/partners/${id}/`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  return { ok: response.ok, result };
}

/** Name with its standing beside it, legal name under it. */
function PartnerName({ partner, P }: { partner: PartnerRow; P: AdminLabels["partners"] }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium break-words">{partner.brandName ?? partner.name}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
            partner.disabled
              ? "bg-[var(--admin-crit-soft)] text-[var(--admin-crit)]"
              : "bg-[var(--admin-accent-soft)] text-[var(--admin-accent)]"
          }`}
        >
          {partner.disabled ? P.statusOff : P.statusOn}
        </span>
      </div>
      {partner.legalName && <div className="text-xs break-words text-[var(--admin-faint)]">{partner.legalName}</div>}
    </>
  );
}

/** Its renters' links (phase C), to check or pass on. */
function PartnerLinks({ partner, P }: { partner: PartnerRow; P: AdminLabels["partners"] }) {
  if (!partner.slug) return <>—</>;
  return (
    <>
      <div className="truncate font-mono text-xs text-[var(--admin-muted)]" title={`/${partner.slug}/`}>
        /{partner.slug}/
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs">
        {(["pickup", "return"] as const).map((form) => (
          <a
            key={form}
            href={`/${partner.slug}/${form}/`}
            target="_blank"
            rel="noreferrer"
            className="whitespace-nowrap text-[var(--admin-accent)] hover:underline"
          >
            {form === "pickup" ? P.linkPickup : P.linkReturn} ↗
          </a>
        ))}
      </div>
    </>
  );
}

/** Name, then the sign-in name under it. */
function PartnerOwners({ partner }: { partner: PartnerRow }) {
  if (partner.owners.length === 0) return <>—</>;
  return (
    <>
      {partner.owners.map((owner) => (
        <div key={owner.username}>
          <div>{owner.displayName}</div>
          <div className="truncate font-mono text-xs text-[var(--admin-faint)]">{owner.username}</div>
        </div>
      ))}
    </>
  );
}

/**
 * The partners already created, with what ZURIAUTO's owner can do to each
 * (phase D, 16.11.2026): look inside read-only, correct its details, switch it
 * off and on. The server checks every one of these; this only offers them.
 */
export function PartnersPanel(props: {
  L: AdminLabels;
  partners: PartnerRow[];
  onAdd: () => void;
  onChanged: () => Promise<void>;
  onMessage: (message: string) => void;
}) {
  const { L } = props;
  const P = L.partners;
  const [editing, setEditing] = useState<PartnerRow | null>(null);
  const [switchingOff, setSwitchingOff] = useState<PartnerRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  /** The open row menu: partner id and layout, as both layouts are in the page. */
  const [menuFor, setMenuFor] = useState<string | null>(null);

  async function view(partner: PartnerRow) {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/view/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ organisationId: partner.id }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        props.onMessage(messageForCode(L, result.code));
        return;
      }
      // A full load, so every screen starts from the partner's records.
      window.location.assign("/admin/");
    } finally {
      setBusy(false);
    }
  }

  async function setDisabled(partner: PartnerRow, disabled: boolean) {
    setBusy(true);
    setDialogError("");
    try {
      const { ok, result } = await patchPartner(partner.id, { disabled });
      if (!ok) {
        if (disabled) setDialogError(messageForCode(L, result.code));
        else props.onMessage(messageForCode(L, result.code));
        return;
      }
      setSwitchingOff(null);
      await props.onChanged();
      props.onMessage((disabled ? P.switchedOff : P.switchedOn).replace("{name}", partner.name));
    } finally {
      setBusy(false);
    }
  }

  /** View, edit and switch off/on, behind one button, as on the fleet table. */
  function actions(partner: PartnerRow, layout: "table" | "card") {
    const key = `${partner.id}:${layout}`;
    const name = partner.brandName ?? partner.name;
    return (
      <RowMenu
        label={`${L.fleet.actions} · ${name}`}
        disabled={busy}
        open={menuFor === key}
        onOpenChange={(next) => setMenuFor(next ? key : null)}
      >
        <RowMenuItem icon={<Eye className="h-4 w-4" aria-hidden="true" />} onSelect={() => void view(partner)}>
          {P.view}
        </RowMenuItem>
        <RowMenuItem icon={<Pencil className="h-4 w-4" aria-hidden="true" />} onSelect={() => setEditing(partner)}>
          {P.edit}
        </RowMenuItem>
        <RowMenuSeparator />
        {partner.disabled ? (
          <RowMenuItem
            icon={<Power className="h-4 w-4" aria-hidden="true" />}
            onSelect={() => void setDisabled(partner, false)}
          >
            {P.switchOn}
          </RowMenuItem>
        ) : (
          <RowMenuItem
            danger
            icon={<Power className="h-4 w-4" aria-hidden="true" />}
            onSelect={() => {
              setDialogError("");
              setSwitchingOff(partner);
            }}
          >
            {P.switchOff}
          </RowMenuItem>
        )}
      </RowMenu>
    );
  }

  return (
    <>
      <Panel
        title={P.heading}
        meta={String(props.partners.length)}
        action={
          <button
            type="button"
            onClick={props.onAdd}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm font-medium transition-colors hover:bg-[var(--admin-sunk)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {P.addPartner}
          </button>
        }
      >
        <p className="px-4 pt-3 text-sm text-[var(--admin-muted)]">{P.intro}</p>
        {props.partners.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--admin-faint)]">{P.none}</p>
        ) : (
          <>
            {/* Wide screens (from 1280px): a table that always fits the panel. Fixed column
                widths, long values wrapped or cut with "…" (whole on hover),
                and the three actions behind one button, so nothing ever
                scrolls sideways. */}
            <table className="mt-2 hidden w-full table-fixed text-sm xl:table">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[15%]" />
                <col className="w-[18%]" />
                <col className="w-[22%]" />
                <col className="w-[10%]" />
                <col className="w-[12%]" />
                <col className="w-12" />
              </colgroup>
              <thead className="bg-[var(--admin-sunk)] text-xs uppercase tracking-wider text-[var(--admin-faint)]">
                <tr>
                  <th className="truncate px-3 py-2.5 text-left font-medium first:pl-4">{P.colName}</th>
                  <th className="truncate px-3 py-2.5 text-left font-medium">{P.colSlug}</th>
                  <th className="truncate px-3 py-2.5 text-left font-medium">{P.colOwner}</th>
                  <th className="truncate px-3 py-2.5 text-left font-medium">{P.colOffice}</th>
                  <th className="truncate px-3 py-2.5 text-right font-medium" title={P.colCars}>{P.colCars}</th>
                  <th className="truncate px-3 py-2.5 text-left font-medium">{P.colCreated}</th>
                  <th className="py-2.5 pr-2" />
                </tr>
              </thead>
              <tbody>
                {props.partners.map((partner) => (
                  <tr key={partner.id} className="border-t border-[var(--admin-rule)] align-top">
                    <td className="py-3 pr-3 pl-4">
                      <PartnerName partner={partner} P={P} />
                    </td>
                    <td className="px-3 py-3">
                      <PartnerLinks partner={partner} P={P} />
                    </td>
                    <td className="px-3 py-3 break-words text-[var(--admin-muted)]">
                      <PartnerOwners partner={partner} />
                    </td>
                    <td className="px-3 py-3 text-[var(--admin-muted)]">
                      <div className="truncate" title={partner.officeEmail ?? undefined}>
                        {partner.officeEmail ?? "—"}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{partner.cars}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--admin-faint)]">
                      {day(partner.createdAt)}
                    </td>
                    <td className="py-2 pr-2">
                      <div className="flex justify-end">{actions(partner, "table")}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Narrower screens: one card per partner, the same facts stacked,
                two per line where there is room. */}
            <ul className="mt-2 divide-y divide-[var(--admin-rule)] border-t border-[var(--admin-rule)] xl:hidden">
              {props.partners.map((partner) => (
                <li key={partner.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <PartnerName partner={partner} P={P} />
                    </div>
                    {actions(partner, "card")}
                  </div>
                  <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
                    <dt className="text-[var(--admin-faint)]">{P.colSlug}</dt>
                    <dd className="min-w-0">
                      <PartnerLinks partner={partner} P={P} />
                    </dd>
                    <dt className="text-[var(--admin-faint)]">{P.colOwner}</dt>
                    <dd className="min-w-0 break-words text-[var(--admin-muted)]">
                      <PartnerOwners partner={partner} />
                    </dd>
                    <dt className="text-[var(--admin-faint)]">{P.colOffice}</dt>
                    <dd className="min-w-0 truncate text-[var(--admin-muted)]" title={partner.officeEmail ?? undefined}>
                      {partner.officeEmail ?? "—"}
                    </dd>
                    <dt className="text-[var(--admin-faint)]">{P.colCars}</dt>
                    <dd className="tabular-nums">{partner.cars}</dd>
                    <dt className="text-[var(--admin-faint)]">{P.colCreated}</dt>
                    <dd className="tabular-nums text-[var(--admin-muted)]">{day(partner.createdAt)}</dd>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={P.editHeading} closeLabel={L.accounts.close}>
        {editing && (
          <PartnerEditForm
            key={editing.id}
            L={L}
            partner={editing}
            onSaved={async (name) => {
              setEditing(null);
              await props.onChanged();
              props.onMessage(P.saved.replace("{name}", name));
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={switchingOff !== null}
        onClose={() => setSwitchingOff(null)}
        title={P.offHeading}
        closeLabel={L.accounts.close}
      >
        {switchingOff && (
          <div className="grid gap-3 text-sm">
            <p>{P.offText.replace("{name}", switchingOff.name)}</p>
            {switchingOff.activeRentals > 0 && (
              <p role="alert" className="rounded-md bg-[var(--admin-attn-soft)] px-3 py-2 text-[var(--admin-attn)]">
                {P.offRunning.replace("{count}", String(switchingOff.activeRentals))}
              </p>
            )}
            <FormError message={dialogError} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSwitchingOff(null)} className={ROW_BUTTON}>
                {P.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void setDisabled(switchingOff, true)}
                className="inline-flex h-8 items-center rounded-md bg-[var(--admin-crit)] px-3 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {P.offConfirm}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

/** Corrects what was given when the partner was created; sends only what changed. */
function PartnerEditForm(props: { L: AdminLabels; partner: PartnerRow; onSaved: (name: string) => Promise<void> }) {
  const { L, partner } = props;
  const P = L.partners;
  const original = {
    brandName: partner.brandName ?? partner.name,
    legalName: partner.legalName ?? "",
    uid: partner.uid ?? "",
    slug: partner.slug ?? "",
    officeEmail: partner.officeEmail ?? "",
  };
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const [uidError, setUidError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const slugChanged = draft.slug.trim().toLowerCase() !== original.slug;

  const fieldLabels: Record<string, string> = {
    brandName: P.brandName,
    legalName: P.legalName,
    uid: P.uid,
    slug: P.slug,
    officeEmail: P.officeEmail,
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (draft.uid.trim() !== original.uid) {
      const problem = uidMessage(L, draft.uid);
      if (problem) {
        setUidError(problem);
        setError(P.errSummary.replace("{fields}", P.uid));
        document.getElementById("partner-edit-uid")?.focus();
        return;
      }
    }
    const changed = Object.fromEntries(
      (Object.keys(draft) as (keyof typeof draft)[])
        .filter((key) => draft[key].trim() !== original[key])
        .map((key) => [key, draft[key]])
    );
    if (Object.keys(changed).length === 0) {
      await props.onSaved(partner.name);
      return;
    }
    setBusy(true);
    try {
      const { ok, result } = await patchPartner(partner.id, changed);
      if (!ok) {
        if (result.code === "invalid" && Array.isArray(result.fields)) {
          const names = result.fields.map((field: string) => fieldLabels[field] ?? field).join(", ");
          setError(P.checkFields.replace("{fields}", names));
        } else {
          setError(messageForCode(L, result.code));
        }
        return;
      }
      await props.onSaved(result.partner?.name ?? partner.name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <Field label={P.brandName}>
        <input required value={draft.brandName} onChange={(e) => setDraft({ ...draft, brandName: e.target.value })} className={INPUT} />
      </Field>
      <Field label={P.legalName}>
        <input required value={draft.legalName} onChange={(e) => setDraft({ ...draft, legalName: e.target.value })} className={INPUT} />
      </Field>
      <Field label={P.uid} hint={P.uidHint} error={uidError} htmlFor="partner-edit-uid">
        <input
          id="partner-edit-uid"
          aria-invalid={uidError ? true : undefined}
          aria-describedby={uidError ? "partner-edit-uid-error" : undefined}
          value={draft.uid}
          placeholder="CHE-123.456.789"
          onChange={(e) => {
            setUidError(undefined);
            setDraft({ ...draft, uid: e.target.value });
          }}
          onBlur={() => setDraft((d) => ({ ...d, uid: normaliseUid(d.uid) ?? d.uid }))}
          autoCapitalize="characters"
          spellCheck={false}
          className={inputClass(uidError, "font-mono")}
        />
      </Field>
      <Field label={P.slug} hint={P.slugHint}>
        <input
          required
          value={draft.slug}
          onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
          autoCapitalize="none"
          spellCheck={false}
          className={`${INPUT} font-mono`}
        />
      </Field>
      {slugChanged && (
        <p className="rounded-md bg-[var(--admin-attn-soft)] px-3 py-2 text-xs text-[var(--admin-attn)]">{P.slugChangeWarning}</p>
      )}
      <Field label={P.officeEmail} hint={P.officeEmailHint}>
        <input
          required
          type="email"
          value={draft.officeEmail}
          onChange={(e) => setDraft({ ...draft, officeEmail: e.target.value })}
          className={INPUT}
        />
      </Field>
      <FormError message={error} />
      <button
        type="submit"
        disabled={busy}
        className="mt-1 h-10 rounded-md bg-[var(--admin-accent)] px-3 text-sm font-medium text-[var(--admin-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {P.save}
      </button>
    </form>
  );
}
