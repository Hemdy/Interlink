import { and, desc, eq, inArray, or } from "drizzle-orm";
import {
  conversations,
  directCalls,
  getDb,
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
    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, id))
      .limit(1);

    if (!conv) return apiError("Conversation not found.", 404);

    const mentorship = await getMentorshipForParticipant(conv.mentorshipId, user.id);
    if (!mentorship) return apiError("Forbidden.", 403);

    if (mentorship.status === "terminated") {
      return apiError("Cannot start calls in a terminated mentorship.", 409);
    }

    const otherUserId =
      mentorship.mentorId === user.id ? mentorship.menteeId : mentorship.mentorId;

    const [blocked] = await db
      .select()
      .from(userBlocks)
      .where(
        or(
          and(eq(userBlocks.blockerId, user.id), eq(userBlocks.blockedUserId, otherUserId)),
          and(eq(userBlocks.blockerId, otherUserId), eq(userBlocks.blockedUserId, user.id)),
        ),
      )
      .limit(1);

    if (blocked) {
      return apiError("Calling is unavailable because one participant has blocked the other.", 403);
    }

    const parsed = await parseBody(request, startDirectCallSchema);
    if (parsed.error) return parsed.error;

    await expireStaleRingingCalls(db);

    const [existingLive] = await db
      .select()
      .from(directCalls)
      .where(
        and(
          eq(directCalls.conversationId, id),
          inArray(directCalls.status, ["ringing", "active"]),
        ),
      )
      .limit(1);

    if (existingLive) {
      return ok({ call: serializeDirectCall(existingLive), reused: true });
    }

    const [inserted] = await db
      .insert(directCalls)
      .values({
        conversationId: id,
        mentorshipId: mentorship.id,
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

    const kindLabel = parsed.data.callType === "video" ? "Video Call" : "Voice Call";
    const callerName = `${user.firstName} ${user.lastName}`.trim();

    await createNotification({
      userId: otherUserId,
      type: "new_message",
      title: `Incoming ${kindLabel} from ${callerName}`,
      message: `Tap to answer ${callerName}'s ${kindLabel.toLowerCase()} in direct messages.`,
      relatedEntityId: id,
      actionUrl: `/messages?chat=${id}&call=${inserted.id}`,
    });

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

    return created({ call: serialized });
  } catch (error) {
    return handleRouteError("conversations/[id]/calls/POST", error);
  }
}
