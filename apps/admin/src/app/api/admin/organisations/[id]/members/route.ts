import { NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { getDb, organisationMembers, organisations, users } from "@interlink/database";
import { adminAssignOrganisationMemberSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(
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

  const parsed = adminAssignOrganisationMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid member email is required." }, { status: 400 });
  }

  const db = getDb();
  const [org] = await db.select().from(organisations).where(eq(organisations.id, id)).limit(1);
  if (!org) {
    return NextResponse.json({ error: "Organisation not found." }, { status: 404 });
  }

  const [seatRow] = await db
    .select({ total: count() })
    .from(organisationMembers)
    .where(eq(organisationMembers.organisationId, id));

  if (Number(seatRow?.total ?? 0) >= org.seatLimit) {
    return NextResponse.json(
      { error: `Seat limit reached (${org.seatLimit} seats). Increase seat limit first.` },
      { status: 409 },
    );
  }

  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.data.userEmail.trim().toLowerCase()))
    .limit(1);

  if (!u) {
    return NextResponse.json({ error: "No Interlink user found with that email." }, { status: 404 });
  }

  const [inserted] = await db
    .insert(organisationMembers)
    .values({
      organisationId: id,
      userId: u.id,
      role: parsed.data.role,
    })
    .onConflictDoUpdate({
      target: [organisationMembers.organisationId, organisationMembers.userId],
      set: { role: parsed.data.role },
    })
    .returning();

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_organisation_member_assigned",
    entityType: "organisation",
    entityId: id,
    metadata: { userId: u.id, role: parsed.data.role },
  });

  return NextResponse.json({ member: inserted }, { status: 201 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { id } = await context.params;
  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId query param is required." }, { status: 400 });
  }

  await getDb()
    .delete(organisationMembers)
    .where(
      and(
        eq(organisationMembers.organisationId, id),
        eq(organisationMembers.userId, userId),
      ),
    );

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_organisation_member_removed",
    entityType: "organisation",
    entityId: id,
    metadata: { userId },
  });

  return NextResponse.json({ ok: true });
}
