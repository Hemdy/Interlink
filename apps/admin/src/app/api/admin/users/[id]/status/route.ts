import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { authSessions, getDb, mentorProfiles, notifications, users } from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const updateAdminUserSchema = z.object({
  status: z.enum(["active", "suspended", "deactivated"]).optional(),
  isFeaturedMentor: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateAdminUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid user update payload." }, { status: 400 });
  }

  const { status, isFeaturedMentor, reason } = parsed.data;
  if (
    (status === "suspended" || status === "deactivated") &&
    (!reason || reason.length < 3)
  ) {
    return NextResponse.json(
      { error: "Please provide a moderation reason (at least 3 characters)." },
      { status: 400 },
    );
  }

  if (id === guard.user.id && status && status !== "active") {
    return NextResponse.json(
      { error: "You cannot suspend or deactivate your own administrator account." },
      { status: 400 },
    );
  }

  const db = getDb();
  const [existing] = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  const now = new Date();
  if (status !== undefined) {
    await db
      .update(users)
      .set({ status, updatedAt: now })
      .where(eq(users.id, id));

    if (status === "suspended" || status === "deactivated") {
      await db
        .update(authSessions)
        .set({ revokedAt: now })
        .where(and(eq(authSessions.userId, id), isNull(authSessions.revokedAt)));
    } else if (status === "active" && existing.status !== "active") {
      await db.insert(notifications).values({
        userId: id,
        title: "Account reactivated",
        message: reason
          ? `Your Interlink account has been reactivated by moderation. Note: ${reason}`
          : "Your Interlink account has been reactivated. You can now resume mentoring and posting.",
        type: "verification_changed",
        actionUrl: "/dashboard",
      });
    }
  }

  if (isFeaturedMentor !== undefined) {
    await db
      .update(mentorProfiles)
      .set({ isFeaturedMentor, updatedAt: now })
      .where(eq(mentorProfiles.userId, id));
  }

  const actionName =
    status === "suspended"
      ? "admin_user_suspended"
      : status === "deactivated"
        ? "admin_user_deactivated"
        : status === "active" && existing.status !== "active"
          ? "admin_user_reactivated"
          : "admin_user_updated";

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: actionName,
    entityType: "user",
    entityId: id,
    metadata: {
      previousStatus: existing.status,
      status,
      isFeaturedMentor,
      targetName: `${existing.firstName} ${existing.lastName}`.trim(),
      targetEmail: existing.email,
      reason: reason ?? null,
    },
  });

  return NextResponse.json({ ok: true });
}
