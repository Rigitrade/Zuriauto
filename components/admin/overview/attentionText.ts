import type { AttentionItem } from "@/lib/admin/attention";
import type { Labels } from "@/components/admin/types";
import { day } from "@/components/admin/format";

/**
 * How one attention item is worded, shared by the Overview band and the bell.
 *
 * One wording in two places, so the bell never names a job differently from
 * the band it points to.
 */

export const problemText = (problem: string, L: Labels): string =>
  (L.payments as Record<string, string>)[`health${problem}`] ?? problem;

export function attentionTitle(item: AttentionItem, L: Labels): string {
  if (item.kind === "problem") return problemText(item.problem ?? "", L);
  if (item.kind === "return") return L.overview.confirmReturn;
  if (item.kind === "ending") return L.overview.endsToday;
  if (item.kind === "fine") return L.overview.finesWaiting;
  if (item.kind === "payment") return L.overview.paymentsWaiting;
  if (item.kind === "balance") return L.overview.balancesWaiting;
  return L.overview.mailNotDelivered;
}

export function attentionDetail(item: AttentionItem, L: Labels, now: Date): string {
  if (item.kind === "problem") return L.payments.problemAct;
  if (item.kind === "balance") {
    const count = item.count ?? 0;
    return `${count} ${count === 1 ? L.overview.balanceOne : L.overview.balanceMany}`;
  }
  if (item.kind === "payment") {
    const count = item.count ?? 0;
    return `${count} ${count === 1 ? L.overview.paymentOne : L.overview.paymentMany}`;
  }
  if (item.kind === "fine") {
    const count = item.count ?? 0;
    return `${count} ${count === 1 ? L.overview.fineOne : L.overview.fineMany}`;
  }
  if (item.kind === "mail") {
    return [item.contractNumber, item.at ? day(item.at) : null]
      .filter(Boolean)
      .join(" · ");
  }

  const parts = [item.carModel, item.carPlate].filter(Boolean);
  if (item.at) {
    const overdue =
      item.kind === "ending" && Date.parse(item.at) < now.getTime();
    parts.push(
      `${item.kind === "return" ? L.overview.returnsOn : ""} ${day(item.at)}${
        overdue ? ` · ${L.overview.overdue}` : ""
      }`.trim()
    );
  }
  return parts.join(" · ");
}

/** Where the item's action lives. A failed mail is resent from the band on
 *  the Overview; the other two are handled on the rentals list. */
export function attentionHref(item: AttentionItem): string {
  if (item.kind === "problem") return "/admin/payments/?tab=review";
  if (item.kind === "fine") return "/admin/fines/?tab=review";
  if (item.kind === "payment") return "/admin/payments/?tab=review";
  if (item.kind === "balance") return "/admin/payments/?tab=owed";
  return item.kind === "mail" ? "/admin" : "/admin/rentals";
}
