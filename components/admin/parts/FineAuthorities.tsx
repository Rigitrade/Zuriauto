"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { useAdmin } from "@/components/admin/shell/AdminContext";
import { Panel } from "@/components/admin/parts/Panel";

/**
 * Police addresses: every force the system knows, with the address drivers
 * are named to, to change or remove (04.12.2026). A force appears with its
 * first fine; the address is set here or from that fine's page.
 */

interface Authority {
  id: string;
  name: string;
  iban: string;
  email: string | null;
  confirmedAt: string | null;
  policeName: string | null;
  fines: number;
}

const button =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--admin-rule-strong)] px-3 text-sm transition-colors hover:bg-[var(--admin-sunk)] disabled:opacity-50";
const primary =
  "h-8 rounded-md bg-[var(--admin-accent)] px-3 text-sm font-medium text-[var(--admin-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50";

function zurichDay(iso: string): string {
  return new Date(iso).toLocaleDateString("de-CH", {
    timeZone: "Europe/Zurich",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function FineAuthorities({ onBack }: { onBack: () => void }) {
  const { L, write, busy } = useAdmin();
  const F = L.fines;
  const [authorities, setAuthorities] = useState<Authority[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/fines/authorities/");
    if (!response.ok) return setFailed(true);
    setAuthorities((await response.json()).authorities);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(id: string) {
    const ok = await write(`/api/admin/fines/authorities/${id}/`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: draft.trim() }),
    });
    if (ok) {
      setEditing(null);
      await load();
    }
  }

  async function remove(id: string) {
    if (!window.confirm(F.authorityRemoveConfirm)) return;
    if (await write(`/api/admin/fines/authorities/${id}/`, { method: "DELETE" })) await load();
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={button}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {F.back}
      </button>

      <header>
        <h1 className="text-xl font-semibold tracking-tight">{F.authorities}</h1>
        <p className="mt-1 text-sm text-[var(--admin-muted)]">{F.authoritiesIntro}</p>
      </header>

      <Panel title={F.authorities} meta={authorities ? String(authorities.length) : undefined}>
        {failed ? (
          <p className="px-4 py-6 text-sm text-[var(--admin-crit)]">{L.errors.generic}</p>
        ) : !authorities ? (
          <p className="px-4 py-6 text-sm text-[var(--admin-faint)]">…</p>
        ) : authorities.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--admin-faint)]">{F.authoritiesEmpty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="bg-[var(--admin-sunk)] text-left text-xs uppercase tracking-wider text-[var(--admin-faint)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{F.authorityColForce}</th>
                  <th className="px-4 py-2.5 font-medium">{F.authorityColEmail}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{F.authorityColFines}</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {authorities.map((a) => (
                  <tr key={a.id} className="border-t border-[var(--admin-rule)] align-top">
                    <td className="px-4 py-3">
                      <strong className="font-medium">{a.policeName ?? a.name}</strong>
                      <span className="block text-xs text-[var(--admin-faint)]">
                        {a.policeName && a.policeName !== a.name ? `${F.authorityAccount}: ${a.name} · ` : ""}
                        {a.iban}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {editing === a.id ? (
                        <form
                          className="flex flex-wrap items-center gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void save(a.id);
                          }}
                        >
                          <input
                            type="email"
                            required
                            autoFocus
                            value={draft}
                            aria-label={F.authorityEmail}
                            onChange={(e) => setDraft(e.target.value)}
                            className="h-8 min-w-[14rem] flex-1 rounded-md border border-[var(--admin-rule-strong)] bg-transparent px-2 text-sm"
                          />
                          <button type="submit" disabled={busy || !draft.trim()} className={primary}>
                            {F.save}
                          </button>
                          <button type="button" className={button} onClick={() => setEditing(null)}>
                            {F.cancel}
                          </button>
                        </form>
                      ) : a.email ? (
                        <>
                          <span className="break-all">{a.email}</span>
                          {a.confirmedAt && (
                            <span className="block text-xs text-[var(--admin-faint)]">
                              {F.nominationConfirmed} · {zurichDay(a.confirmedAt)}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-[var(--admin-attn)]">{F.authorityNoEmail}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{a.fines}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {editing !== a.id && (
                        <span className="inline-flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            className={button}
                            onClick={() => {
                              setEditing(a.id);
                              setDraft(a.email ?? "");
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            {F.authorityEdit}
                          </button>
                          {a.email && (
                            <button
                              type="button"
                              disabled={busy}
                              className={`${button} text-[var(--admin-crit)]`}
                              onClick={() => void remove(a.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {F.authorityRemove}
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
