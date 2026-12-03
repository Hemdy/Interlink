import { NextResponse } from "next/server";
import { getDb, organisations } from "@interlink/database";
import { adminCreateOrganisationSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 64);
  return `${base || "org"}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function POST(request: Request) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adminCreateOrganisationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid organisation payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const now = new Date();
  const [created] = await getDb()
    .insert(organisations)
    .values({
      name: d.name,
      slug: slugifyOrgName(d.name),
      contactEmail: d.contactEmail,
      customPriceCents: d.customPriceCents,
      billingInterval: d.billingInterval,
      currency: d.currency,
      seatLimit: d.seatLimit,
      status: d.status,
      contractNotes: d.contractNotes ?? null,
      privateCommunitiesEnabled: d.privateCommunitiesEnabled,
      programmeReportingEnabled: d.programmeReportingEnabled,
      currentPeriodStart: now,
      currentPeriodEnd: new Date(
        now.getTime() + (d.billingInterval === "year" ? 365 : 30) * 24 * 60 * 60 * 1000,
      ),
    })
    .returning();

  if (created) {
    await recordAdminAuditLog({
      actorId: guard.user.id,
      action: "admin_organisation_created",
      entityType: "organisation",
      entityId: created.id,
      metadata: { name: created.name, seatLimit: created.seatLimit, status: created.status },
    });
  }

  return NextResponse.json({ organisation: created }, { status: 201 });
}
