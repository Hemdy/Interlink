import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, organisations } from "@interlink/database";
import { adminUpdateOrganisationSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adminUpdateOrganisationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid organisation update payload.", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const [updated] = await getDb()
    .update(organisations)
    .set({
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.contactEmail !== undefined ? { contactEmail: d.contactEmail } : {}),
      ...(d.customPriceCents !== undefined ? { customPriceCents: d.customPriceCents } : {}),
      ...(d.billingInterval !== undefined ? { billingInterval: d.billingInterval } : {}),
      ...(d.currency !== undefined ? { currency: d.currency } : {}),
      ...(d.seatLimit !== undefined ? { seatLimit: d.seatLimit } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
      ...(d.contractNotes !== undefined ? { contractNotes: d.contractNotes } : {}),
      ...(d.privateCommunitiesEnabled !== undefined
        ? { privateCommunitiesEnabled: d.privateCommunitiesEnabled }
        : {}),
      ...(d.programmeReportingEnabled !== undefined
        ? { programmeReportingEnabled: d.programmeReportingEnabled }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(organisations.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Organisation not found." }, { status: 404 });
  }

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_organisation_updated",
    entityType: "organisation",
    entityId: updated.id,
    metadata: { status: updated.status, seatLimit: updated.seatLimit },
  });

  return NextResponse.json({ organisation: updated });
}
