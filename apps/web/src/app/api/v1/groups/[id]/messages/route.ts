import { and, asc, eq } from "drizzle-orm";
import {
  getDb,
  mentorshipGroupMembers,
  mentorshipGroupMessages,
  mentorshipGroups,
  users,
} from "@interlink/database";
import { sendGroupMessageSchema, uuidSchema } from "@interlink/validation";
import {
  apiError,
  created,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getActiveGroupRecipientIds } from "@/features/groups/infrastructure/groupQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

async function canAccessGroupMessages(groupId: string, userId: string): Promise<boolean> {
  const db = getDb();
  const [group] = await db
    .select({ mentorId: mentorshipGroups.mentorId })
    .from(mentorshipGroups)
    .where(eq(mentorshipGroups.id, groupId))
    .limit(1);
  if (!group) return false;
  if (group.mentorId === userId) return true;

  const [member] = await db
    .select({ status: mentorshipGroupMembers.status })
    .from(mentorshipGroupMembers)
    .where(
      and(
        eq(mentorshipGroupMembers.groupId, groupId),
        eq(mentorshipGroupMembers.userId, userId),
      ),
    )
    .limit(1);

  return member?.status === "active";
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid group ID.", 400);

    const allowed = await canAccessGroupMessages(id, user.id);
    if (!allowed) return apiError("Forbidden.", 403);

    const rows = await getDb()
      .select({
        id: mentorshipGroupMessages.id,
        groupId: mentorshipGroupMessages.groupId,
        senderId: mentorshipGroupMessages.senderId,
        senderFirstName: users.firstName,
        senderLastName: users.lastName,
        senderImage: users.profileImage,
        replyToMessageId: mentorshipGroupMessages.replyToMessageId,
        content: mentorshipGroupMessages.content,
        attachmentUrl: mentorshipGroupMessages.attachmentUrl,
        createdAt: mentorshipGroupMessages.createdAt,
      })
      .from(mentorshipGroupMessages)
      .innerJoin(users, eq(mentorshipGroupMessages.senderId, users.id))
      .where(eq(mentorshipGroupMessages.groupId, id))
      .orderBy(asc(mentorshipGroupMessages.createdAt))
      .limit(200);

    return ok({
      messages: rows.map((m) => ({
        id: m.id,
        groupId: m.groupId,
        senderId: m.senderId,
        senderName: `${m.senderFirstName} ${m.senderLastName}`.trim(),
        senderImage: m.senderImage,
        replyToMessageId: m.replyToMessageId ?? null,
        content: m.content,
        attachmentUrl: m.attachmentUrl,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleRouteError("groups/[id]/messages/GET", error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid group ID.", 400);

    const allowed = await canAccessGroupMessages(id, user.id);
    if (!allowed) return apiError("Join this mentorship group to send messages.", 403);

    const parsed = await parseBody(request, sendGroupMessageSchema);
    if (parsed.error) return parsed.error;

    const db = getDb();
    let validReplyId: string | null = null;
    if (parsed.data.replyToMessageId) {
      const [parent] = await db
        .select({ id: mentorshipGroupMessages.id })
        .from(mentorshipGroupMessages)
        .where(
          and(
            eq(mentorshipGroupMessages.id, parsed.data.replyToMessageId),
            eq(mentorshipGroupMessages.groupId, id),
          ),
        )
        .limit(1);
      if (parent) validReplyId = parent.id;
    }

    const now = new Date();
    const [inserted] = await db
      .insert(mentorshipGroupMessages)
      .values({
        groupId: id,
        senderId: user.id,
        replyToMessageId: validReplyId,
        content: parsed.data.content,
        attachmentUrl: parsed.data.attachmentUrl || null,
      })
      .returning();

    const [group] = await db
      .update(mentorshipGroups)
      .set({ updatedAt: now })
      .where(eq(mentorshipGroups.id, id))
      .returning({ name: mentorshipGroups.name });

    const recipients = await getActiveGroupRecipientIds(id, user.id);
    await Promise.all(
      recipients.map((recipientId) =>
        createNotification({
          userId: recipientId,
          type: "new_message",
          title: `${user.firstName} in ${group?.name ?? "Group"}`,
          message:
            parsed.data.content.length > 90
              ? `${parsed.data.content.slice(0, 90)}...`
              : parsed.data.content,
          relatedEntityId: id,
          actionUrl: `/groups/${id}`,
        }),
      ),
    );

    const payloadMsg = inserted
      ? {
          id: inserted.id,
          groupId: inserted.groupId,
          senderId: inserted.senderId,
          senderName: `${user.firstName} ${user.lastName}`.trim(),
          senderImage: user.profileImage ?? null,
          replyToMessageId: inserted.replyToMessageId ?? null,
          content: inserted.content,
          attachmentUrl: inserted.attachmentUrl,
          createdAt: inserted.createdAt.toISOString(),
        }
      : null;

    if (payloadMsg) {
      void publishRealtimeEvent([...recipients, user.id], {
        type: "group:message",
        groupId: id,
        message: payloadMsg,
      });
    }

    return created({ message: payloadMsg });
  } catch (error) {
    return handleRouteError("groups/[id]/messages/POST", error);
  }
}
