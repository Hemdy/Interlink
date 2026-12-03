import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, mentorProfiles, users } from "@interlink/database";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const updateAdminUserSchema = z.object({
  status: z.enum(["active", "suspended", "deactivated"]).optional(),
  isFeaturedMentor: z.boolean().optional(),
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

  const parsed = updateAdminUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid user update payload." }, { status: 400 });
  }

  const db = getDb();
  const { status, isFeaturedMentor } = parsed.data;

  if (status !== undefined) {
    await db
      .update(users)
      .set({ status, updatedAt: new Date() })
      .where(eq(users.id, id));
  }

  if (isFeaturedMentor !== undefined) {
    await db
      .update(mentorProfiles)
      .set({ isFeaturedMentor, updatedAt: new Date() })
      .where(eq(mentorProfiles.userId, id));
  }

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_user_updated",
    entityType: "user",
    entityId: id,
    metadata: { status, isFeaturedMentor },
  });

  return NextResponse.json({ ok: true });
}
