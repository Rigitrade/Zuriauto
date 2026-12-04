import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { notFound } from "@/lib/admin/scope";
import { setAuthorityEmail } from "@/lib/fines/authorities";
import { isEmailAddress } from "@/lib/fines/nomination";

/** Change a police force's address (PATCH) or remove it (DELETE). */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ email: z.string().trim().min(3).max(200) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ code: "bad-request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success || !isEmailAddress(parsed.data.email)) {
    return NextResponse.json({ code: "bad-request" }, { status: 400 });
  }
  const saved = await setAuthorityEmail(
    prisma,
    user.organisationId,
    (await params).id,
    parsed.data.email,
    { id: user.id, displayName: user.displayName },
    new Date()
  );
  return saved ? NextResponse.json({ ok: true }) : notFound();
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ code: "unauthorised" }, { status: 401 });
  }
  const removed = await setAuthorityEmail(
    prisma,
    user.organisationId,
    (await params).id,
    null,
    { id: user.id, displayName: user.displayName },
    new Date()
  );
  return removed ? NextResponse.json({ ok: true }) : notFound();
}
