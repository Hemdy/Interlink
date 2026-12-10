import { after } from "next/server";
import { and, desc, eq, gt, or } from "drizzle-orm";
import {
  conversations,
  directCalls,
  getDb,
  mentorships,
  userBlocks,
} from "@interlink/database";
import { startDirectCallSchema, uuidSchema } from "@interlink/validation";
import {
  apiError,
  created,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getMentorshipForParticipant } from "@/features/mentorships/infrastructure/mentorshipQueries";
import {
  expireStaleRingingCalls,
  recordCallSummaryMessage,
  serializeDirectCall,
} from "@/features/messaging/infrastructure/conversationQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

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

    await expireStaleRingingCalls(db);

    const [latestCall] = await db
      .select()
      .from(directCalls)
      .where(eq(directCalls.conversationId, id))
      .orderBy(desc(directCalls.startedAt))
      .limit(1);

    return ok({ call: latestCall ? serializeDirectCall(latestCall) : null });
  } catch (error) {
    return handleRouteError("conversations/[id]/calls/GET", error);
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
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid conversation ID.", 400);

    const db = getDb();
    const [parsed, [convRow]] = await Promise.all([
      parseBody(request, startDirectCallSchema),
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
      return apiError("Cannot start calls in a terminated mentorship.", 409);
    }

    const otherUserId = convRow.mentorId === user.id ? convRow.menteeId : convRow.mentorId;
    const staleCutoff = new Date(Date.now() - 45_000);

    const [blocked, existingLive] = await Promise.all([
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
      db
        .select()
        .from(directCalls)
        .where(
          and(
            eq(directCalls.conversationId, id),
            or(
              eq(directCalls.status, "active"),
              and(
                eq(directCalls.status, "ringing"),
                gt(directCalls.startedAt, staleCutoff),
              ),
            ),
          ),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
    ]);

    if (blocked) {
      return apiError("Calling is unavailable because one participant has blocked the other.", 403);
    }

    if (existingLive) {
      // Genuine glare: partner started ringing us within the active window — hand over incoming call cleanly
      if (existingLive.status === "ringing" && existingLive.callerId === otherUserId) {
        return ok({ call: serializeDirectCall(existingLive), reused: true });
      }

      // Close orphaned ringing/active call left behind by closed tabs or switched call types
      // before creating a clean call with fresh SDP and empty ICE candidates.
      if (parsed.data.replaceStale !== false) {
        const now = new Date();
        const closeStatus = existingLive.status === "ringing" ? "cancelled" : "ended";
        const durationSeconds = existingLive.answeredAt
          ? Math.max(0, Math.round((now.getTime() - existingLive.answeredAt.getTime()) / 1000))
          : null;
        const [closedRow] = await db
          .update(directCalls)
          .set({
            status: closeStatus,
            endedAt: now,
            endedBy: user.id,
            durationSeconds,
            updatedAt: now,
          })
          .where(eq(directCalls.id, existingLive.id))
          .returning();
        if (closedRow) {
          void publishRealtimeEvent([existingLive.callerId, existingLive.calleeId], {
            type: "call:updated",
            call: serializeDirectCall(closedRow),
          });
          after(async () => {
            await recordCallSummaryMessage(db, {
              conversationId: id,
              mentorshipId: convRow.mentorshipId,
              actorId: user.id,
              callType: existingLive.callType === "video" ? "video" : "audio",
              status: closeStatus === "cancelled" ? "missed" : closeStatus,
              durationSeconds,
              recipientIds: [existingLive.callerId, existingLive.calleeId],
            }).catch(() => undefined);
          });
        }
      } else {
        return ok({ call: serializeDirectCall(existingLive), reused: true });
      }
    }

    const [inserted] = await db
      .insert(directCalls)
      .values({
        conversationId: id,
        mentorshipId: convRow.mentorshipId,
        callerId: user.id,
        calleeId: otherUserId,
        callType: parsed.data.callType,
        status: "ringing",
        offerSdp: parsed.data.offerSdp ?? null,
      })
      .returning();

    if (!inserted) {
      return apiError("Failed to initiate call.", 500);
    }

    const serialized = serializeDirectCall(inserted);
    void publishRealtimeEvent([otherUserId], {
      type: "call:incoming",
      call: serialized,
      caller: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImage: user.profileImage ?? null,
      },
    });
    void publishRealtimeEvent([user.id], {
      type: "call:updated",
      call: serialized,
    });

    const kindLabel = parsed.data.callType === "video" ? "Video Call" : "Voice Call";
    const callerName = `${user.firstName} ${user.lastName}`.trim();

    after(async () => {
      await Promise.all([
        expireStaleRingingCalls(db),
        createNotification({
          userId: otherUserId,
          type: "new_message",
          title: `Incoming ${kindLabel} from ${callerName}`,
          message: `Tap to answer ${callerName}'s ${kindLabel.toLowerCase()} in direct messages.`,
          relatedEntityId: id,
          actionUrl: `/messages?chat=${id}&call=${inserted.id}`,
        }),
      ]).catch(() => undefined);
    });

    return created({ call: serialized });
  } catch (error) {
    return handleRouteError("conversations/[id]/calls/POST", error);
  }
}
