import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { paymentList, paymentMailIssues, type PaymentTab } from "@/lib/payments/queries";
import { paymentHealth } from "@/lib/payments/health";
import { paymentReview } from "@/lib/payments/review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABS: PaymentTab[] = ["review", "booked", "all", "history"];

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  const asked = new URL(request.url).searchParams.get("tab") as PaymentTab | null;
  const tab = asked && TABS.includes(asked) ? asked : "review";
  const [payments, issues, groups, health] = await Promise.all([
    paymentList(prisma, user.organisationId, tab),
    paymentMailIssues(prisma, user.organisationId),
    tab === "review" ? paymentReview(prisma, user.organisationId, new Date()) : null,
    paymentHealth(prisma, user.organisationId, new Date()),
  ]);
  return NextResponse.json({ payments, issues, groups, health }, { headers: { "cache-control": "no-store" } });
}
