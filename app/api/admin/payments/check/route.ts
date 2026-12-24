import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/session";
import { siteOrganisation } from "@/lib/organisation";
import { runPayments } from "@/lib/payments/run";
import { fetchTwintMails, readMailboxConfig } from "@/lib/payments/twint/mailbox";
import { readLifecycleMailConfig } from "@/lib/rental/lifecycleMail";

/** "Check now": the payments job, when the office does not want to wait for it. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ code: "unauthorised" }, { status: 401 });

  // The mailbox is the site's own company's; a partner has none to read.
  const site = await siteOrganisation(prisma);
  if (user.organisationId !== site.id) return NextResponse.json({ code: "not-found" }, { status: 404 });
  const config = readMailboxConfig();
  if (!config) return NextResponse.json({ code: "not-configured" }, { status: 409 });

  const { ok, summary } = await runPayments({
    client: prisma,
    organisationId: site.id,
    fetchMails: () => fetchTwintMails(config, new Date()),
    mail: readLifecycleMailConfig(),
    baseUrl: process.env.SITE_URL || new URL(request.url).origin,
    now: new Date(),
  });
  // Also after a failed run: the page then shows what is wrong.
  return NextResponse.json({ ok, ...summary });
}
