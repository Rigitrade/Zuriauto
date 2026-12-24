import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { paymentList, paymentMailIssues, paymentsOfMonth, type PaymentTab } from "@/lib/payments/queries";
import { paymentHealth } from "@/lib/payments/health";
import { paymentReview } from "@/lib/payments/review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABS: PaymentTab[] = ["review", "booked", "all", "history"];

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const month = params.get("month");
  if (month !== null) {
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ code: "invalid" }, { status: 400 });
    const payments = await paymentsOfMonth(prisma, user.organisationId, month);
    return NextResponse.json({ payments }, { headers: { "cache-control": "no-store" } });
  }
  const asked = params.get("tab") as PaymentTab | null;
  const tab = asked && TABS.includes(asked) ? asked : "review";
  const [payments, issues, groups, health] = await Promise.all([
    paymentList(prisma, user.organisationId, tab),
    paymentMailIssues(prisma, user.organisationId),
    tab === "review" ? paymentReview(prisma, user.organisationId, new Date()) : null,
    paymentHealth(prisma, user.organisationId, new Date()),
  ]);
  return NextResponse.json({ payments, issues, groups, health }, { headers: { "cache-control": "no-store" } });
}
