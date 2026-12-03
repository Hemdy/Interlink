import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, mentorProfiles, notifications } from "@interlink/database";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const verificationSchema = z.object({
  verificationStatus: z.enum(["registered", "reviewed", "verified", "rejected"]),
  notes: z.string().trim().max(500).optional(),
});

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

  const parsed = verificationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid verification payload." }, { status: 400 });
  }

  const db = getDb();
  const [updated] = await db
    .update(mentorProfiles)
    .set({
      verificationStatus: parsed.data.verificationStatus,
      lastVerifiedAt: parsed.data.verificationStatus === "verified" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(mentorProfiles.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Mentor profile not found." }, { status: 404 });
  }

  await db.insert(notifications).values({
    userId: updated.userId,
    type: "verification_changed",
    title: `Mentor Verification: ${parsed.data.verificationStatus}`,
    message:
      parsed.data.notes ||
      `Your mentor verification status was updated to ${parsed.data.verificationStatus}.`,
    relatedEntityId: updated.id,
    actionUrl: "/profile",
  });

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_verification_updated",
    entityType: "mentor_profile",
    entityId: updated.id,
    metadata: { verificationStatus: parsed.data.verificationStatus },
  });

  return NextResponse.json({ profile: updated });
}
