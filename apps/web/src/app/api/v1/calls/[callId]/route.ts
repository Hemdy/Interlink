import { eq, sql } from "drizzle-orm";
import { directCalls, getDb, users } from "@interlink/database";
import { updateDirectCallSchema, uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  expireStaleRingingCalls,
  recordCallSummaryMessage,
  serializeDirectCall,
} from "@/features/messaging/infrastructure/conversationQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ callId: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { callId } = await context.params;
    if (!uuidSchema.safeParse(callId).success) return apiError("Invalid call ID.", 400);

    const db = getDb();
    await expireStaleRingingCalls(db);

    const [call] = await db
      .select()
      .from(directCalls)
      .where(eq(directCalls.id, callId))
      .limit(1);

    if (!call) return apiError("Call not found.", 404);
    if (call.callerId !== user.id && call.calleeId !== user.id) {
      return apiError("Forbidden.", 403);
    }

    return ok({ call: serializeDirectCall(call) });
  } catch (error) {
    return handleRouteError("calls/[callId]/GET", error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ callId: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { callId } = await context.params;
    if (!uuidSchema.safeParse(callId).success) return apiError("Invalid call ID.", 400);

    const parsed = await parseBody(request, updateDirectCallSchema);
    if (parsed.error) return parsed.error;

    const db = getDb();
    await expireStaleRingingCalls(db);

    const [call] = await db
      .select()
      .from(directCalls)
      .where(eq(directCalls.id, callId))
      .limit(1);

    if (!call) return apiError("Call not found.", 404);

    const isCaller = call.callerId === user.id;
    const isCallee = call.calleeId === user.id;
    if (!isCaller && !isCallee) return apiError("Forbidden.", 403);

    const { action, sdp, candidate } = parsed.data;
    const now = new Date();
    const callType = call.callType === "video" ? "video" : "audio";
    const kindLabel = callType === "video" ? "video call" : "voice call";
    const emitCallUpdate = (row: typeof directCalls.$inferSelect | undefined) => {
      if (!row) return null;
      const serialized = serializeDirectCall(row);
      void publishRealtimeEvent([call.callerId, call.calleeId], {
        type: "call:updated",
        call: serialized,
      });
      return serialized;
    };

    if (action === "offer") {
      if (!isCaller) return apiError("Only caller may set offer SDP.", 403);
      if (!sdp) return apiError("Offer SDP is required.", 400);
      const [updated] = await db
        .update(directCalls)
        .set({ offerSdp: sdp, updatedAt: now })
        .where(eq(directCalls.id, callId))
        .returning();
      return ok({ call: emitCallUpdate(updated) });
    }

    if (action === "answer") {
      if (!isCallee) return apiError("Only callee may answer the call.", 403);
      if (call.status !== "ringing" && call.status !== "active") {
        return apiError("Call is no longer ringing.", 409);
      }
      const [updated] = await db
        .update(directCalls)
        .set({
          status: "active",
          answerSdp: sdp ?? call.answerSdp ?? null,
          answeredAt: call.answeredAt ?? now,
          updatedAt: now,
        })
        .where(eq(directCalls.id, callId))
        .returning();
      return ok({ call: emitCallUpdate(updated) });
    }

    if (action === "candidate") {
      if (!candidate) return apiError("ICE candidate payload required.", 400);
      const serializedCandidate = JSON.stringify([candidate]);
      const [updated] = await db
        .update(directCalls)
        .set({
          ...(isCaller
            ? {
                callerCandidates: sql`${directCalls.callerCandidates} || ${serializedCandidate}::jsonb`,
              }
            : {
                calleeCandidates: sql`${directCalls.calleeCandidates} || ${serializedCandidate}::jsonb`,
              }),
          updatedAt: now,
        })
        .where(eq(directCalls.id, callId))
        .returning();
      return ok({ call: emitCallUpdate(updated) });
    }

    if (action === "decline") {
      if (!isCallee) return apiError("Only callee may decline the call.", 403);
      if (call.status !== "ringing") {
        return ok({ call: serializeDirectCall(call) });
      }
      const [updated] = await db
        .update(directCalls)
        .set({
          status: "declined",
          endedAt: now,
          endedBy: user.id,
          updatedAt: now,
        })
        .where(eq(directCalls.id, callId))
        .returning();

      await recordCallSummaryMessage(db, {
        conversationId: call.conversationId,
        mentorshipId: call.mentorshipId,
        actorId: user.id,
        callType,
        status: "declined",
        durationSeconds: null,
        recipientIds: [call.callerId, call.calleeId],
      });

      const [calleeUser] = await db
        .select({ firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      const calleeName = calleeUser
        ? `${calleeUser.firstName} ${calleeUser.lastName}`.trim()
        : "Your partner";

      await createNotification({
        userId: call.callerId,
        type: "new_message",
        title: `${calleeName} declined your ${kindLabel}`,
        message: "Tap to send a message or schedule another time.",
        relatedEntityId: call.conversationId,
        actionUrl: `/messages?chat=${call.conversationId}`,
      });

      return ok({ call: emitCallUpdate(updated) });
    }

    if (action === "cancel") {
      if (!isCaller) return apiError("Only caller may cancel an outgoing call.", 403);
      if (call.status !== "ringing") {
        return ok({ call: serializeDirectCall(call) });
      }
      const [updated] = await db
        .update(directCalls)
        .set({
          status: "cancelled",
          endedAt: now,
          endedBy: user.id,
          updatedAt: now,
        })
        .where(eq(directCalls.id, callId))
        .returning();

      await recordCallSummaryMessage(db, {
        conversationId: call.conversationId,
        mentorshipId: call.mentorshipId,
        actorId: user.id,
        callType,
        status: "missed",
        durationSeconds: null,
        recipientIds: [call.callerId, call.calleeId],
      });

      const callerName = `${user.firstName} ${user.lastName}`.trim();
      await createNotification({
        userId: call.calleeId,
        type: "new_message",
        title: `Missed ${kindLabel} from ${callerName}`,
        message: `You missed a ${kindLabel} from ${callerName}.`,
        relatedEntityId: call.conversationId,
        actionUrl: `/messages?chat=${call.conversationId}`,
      });

      return ok({ call: emitCallUpdate(updated) });
    }

    // action === "end"
    if (["ended", "declined", "missed", "cancelled"].includes(call.status)) {
      return ok({ call: serializeDirectCall(call) });
    }

    const durationSeconds = call.answeredAt
      ? Math.max(0, Math.round((now.getTime() - call.answeredAt.getTime()) / 1000))
      : null;
    const nextStatus = call.status === "ringing" ? (isCaller ? "cancelled" : "declined") : "ended";

    const [updated] = await db
      .update(directCalls)
      .set({
        status: nextStatus,
        endedAt: now,
        endedBy: user.id,
        durationSeconds,
        updatedAt: now,
      })
      .where(eq(directCalls.id, callId))
      .returning();

    await recordCallSummaryMessage(db, {
      conversationId: call.conversationId,
      mentorshipId: call.mentorshipId,
      actorId: user.id,
      callType,
      status: nextStatus,
      durationSeconds,
      recipientIds: [call.callerId, call.calleeId],
    });

    if (nextStatus === "cancelled") {
      const callerName = `${user.firstName} ${user.lastName}`.trim();
      await createNotification({
        userId: call.calleeId,
        type: "new_message",
        title: `Missed ${kindLabel} from ${callerName}`,
        message: `You missed a ${kindLabel} from ${callerName}.`,
        relatedEntityId: call.conversationId,
        actionUrl: `/messages?chat=${call.conversationId}`,
      });
    }

    return ok({ call: emitCallUpdate(updated) });
  } catch (error) {
    return handleRouteError("calls/[callId]/PATCH", error);
  }
}
