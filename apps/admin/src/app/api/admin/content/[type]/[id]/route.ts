import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  communityPosts,
  getDb,
  mentorReels,
  notifications,
  resources,
  users,
} from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { recordAdminAuditLog, requireAdminApiUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const removeContentSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a moderation reason (at least 3 characters).")
    .max(500),
});

export async function DELETE(
  request: Request,
  context: { params: Promise<{ type: string; id: string }> },
) {
  const guard = await requireAdminApiUser();
  if (guard.error) return guard.error;

  const { type, id } = await context.params;
  if (!["post", "reel", "resource"].includes(type)) {
    return NextResponse.json({ error: "Unsupported content type." }, { status: 400 });
  }
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid content ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = removeContentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Moderation reason is required." },
      { status: 400 },
    );
  }

  const { reason } = parsed.data;
  const db = getDb();

  let authorId: string | null;
  let title: string;
  let snippet: string;
  let mediaType: string | null;
  let mediaUrl: string | null;

  if (type === "post") {
    const [existing] = await db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }
    authorId = existing.authorId;
    title = existing.title || `${existing.postType} post`;
    snippet = existing.body.slice(0, 180);
    mediaType = existing.mediaType;
    mediaUrl = existing.mediaUrl;
    await db.delete(communityPosts).where(eq(communityPosts.id, id));
  } else if (type === "reel") {
    const [existing] = await db
      .select()
      .from(mentorReels)
      .where(eq(mentorReels.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Video reel not found." }, { status: 404 });
    }
    authorId = existing.mentorId;
    title = existing.title;
    snippet = existing.summary.slice(0, 180);
    mediaType = "video";
    mediaUrl = existing.videoUrl;
    await db.delete(mentorReels).where(eq(mentorReels.id, id));
  } else {
    const [existing] = await db
      .select()
      .from(resources)
      .where(eq(resources.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Resource not found." }, { status: 404 });
    }
    authorId = existing.createdBy;
    title = existing.title;
    snippet = existing.description.slice(0, 180);
    mediaType = existing.resourceType;
    mediaUrl = existing.externalUrl;
    await db.delete(resources).where(eq(resources.id, id));
  }

  let authorName = "Member";
  let authorEmail = "";
  if (authorId) {
    const [authorRow] = await db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, authorId))
      .limit(1);
    if (authorRow) {
      authorName = `${authorRow.firstName} ${authorRow.lastName}`.trim();
      authorEmail = authorRow.email;
    }

    await db.insert(notifications).values({
      userId: authorId,
      title: "Content removed by moderation",
      message: `Your ${type} "${title}" was removed. Reason: ${reason}`,
      type: "report_updated",
      actionUrl: "/profile",
    });
  }

  await recordAdminAuditLog({
    actorId: guard.user.id,
    action: "admin_content_removed",
    entityType: type,
    entityId: id,
    metadata: {
      contentType: type,
      title,
      snippet,
      mediaType,
      mediaUrl,
      authorId,
      authorName,
      authorEmail,
      reason,
    },
  });

  return NextResponse.json({ ok: true });
}
