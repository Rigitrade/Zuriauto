import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { listAuthorities } from "@/lib/fines/authorities";

/** The police forces this company's fines come from, with their addresses. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  }
  return NextResponse.json(
    { authorities: await listAuthorities(prisma, user.organisationId) },
    { headers: { "cache-control": "no-store" } }
  );
}
