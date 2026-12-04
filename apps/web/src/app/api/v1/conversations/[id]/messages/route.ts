import { after } from "next/server";
import { and, asc, eq, ne, or } from "drizzle-orm";
import {
  conversations,
  getDb,
  mentorships,
  messages,
  userBlocks,
} from "@interlink/database";
import { sendMessageSchema, uuidSchema } from "@interlink/validation";
import { apiError, created, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getMentorshipForParticipant } from "@/features/mentorships/infrastructure/mentorshipQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) return apiError("Invalid conversation ID.", 400);

  const db = getDb();
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, id))
    .limit(1);

  if (!conv) return apiError("Conversation not found.", 404);

  const mentorship = await getMentorshipForParticipant(conv.mentorshipId, user.id);
  if (!mentorship) return apiError("Forbidden.", 403);

  const msgRows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));

  // Mark incoming unread messages as read
  await db
    .update(messages)
    .set({ readAt: new Date() })
    .where(and(eq(messages.conversationId, id), ne(messages.senderId, user.id)));

  void publishRealtimeEvent([user.id], { type: "messages:unread" });

  return ok({ messages: msgRows });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) return apiError("Invalid conversation ID.", 400);

  const db = getDb();
  const [parsed, [convRow]] = await Promise.all([
    parseBody(request, sendMessageSchema),
    db
      .select({
        conversationId: conversations.id,
        mentorshipId: mentorships.id,
        mentorId: mentorships.mentorId,
        menteeId: mentorships.menteeId,
        mentorshipStatus: mentorships.status,
      })
      .from(conversations)
      .innerJoin(mentorships, eq(conversations.mentorshipId, mentorships.id))
      .where(eq(conversations.id, id))
      .limit(1),
  ]);

  if (parsed.error) return parsed.error;
  if (!convRow) return apiError("Conversation not found.", 404);
  if (convRow.mentorId !== user.id && convRow.menteeId !== user.id) {
    return apiError("Forbidden.", 403);
  }
  if (convRow.mentorshipStatus === "terminated") {
    return apiError("Cannot send messages in a terminated mentorship.", 409);
  }

  const otherUserId = convRow.mentorId === user.id ? convRow.menteeId : convRow.mentorId;

  const [blocked, replyTarget] = await Promise.all([
    db
      .select({ blockerId: userBlocks.blockerId })
      .from(userBlocks)
      .where(
        or(
          and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedUserId, otherUserId)),
          and(eq(userBlocks.blockerId, otherUserId), eq(userBlocks.blockedUserId, user.id)),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    parsed.data.replyToMessageId
      ? db
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              eq(messages.id, parsed.data.replyToMessageId),
              eq(messages.conversationId, id),
            ),
          )
          .limit(1)
          .then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
  ]);

  if (blocked) {
    return apiError("Messaging is disabled because one participant has blocked the other.", 403);
  }
  if (parsed.data.replyToMessageId && !replyTarget) {
    return apiError("Replied message was not found in this conversation.", 404);
  }

  const now = new Date();
  const [msg] = await db
    .insert(messages)
    .values({
      conversationId: id,
      senderId: user.id,
      replyToMessageId: replyTarget?.id ?? null,
      content: parsed.data.content,
      attachmentUrl: parsed.data.attachmentUrl || null,
    })
    .returning();

  if (msg) {
    const serialized = {
      id: msg.id,
      senderId: msg.senderId,
      replyToMessageId: msg.replyToMessageId ?? null,
      content: msg.content,
      attachmentUrl: msg.attachmentUrl,
      createdAt: msg.createdAt.toISOString(),
    };
    void publishRealtimeEvent([otherUserId, user.id], {
      type: "dm:message",
      conversationId: id,
      message: serialized,
    });
    void publishRealtimeEvent([otherUserId], { type: "messages:unread" });
  }

  after(async () => {
    await Promise.all([
      db.update(conversations).set({ updatedAt: now }).where(eq(conversations.id, id)),
      db
        .update(mentorships)
        .set({ lastActivityAt: now, updatedAt: now })
        .where(eq(mentorships.id, convRow.mentorshipId)),
      createNotification({
        userId: otherUserId,
        type: "new_message",
        title: `New message from ${user.firstName}`,
        message:
          parsed.data.content.length > 90
            ? `${parsed.data.content.slice(0, 90)}...`
            : parsed.data.content,
        relatedEntityId: convRow.mentorshipId,
        actionUrl: `/mentorships/${convRow.mentorshipId}`,
      }),
    ]).catch(() => undefined);
  });

  return created({ message: msg });
}
