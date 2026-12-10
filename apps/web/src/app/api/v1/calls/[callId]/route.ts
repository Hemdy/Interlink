import { after } from "next/server";
import { eq, sql } from "drizzle-orm";
import { directCalls, getDb } from "@interlink/database";
import { updateDirectCallSchema, uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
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
    const [call] = await db
      .select()
      .from(directCalls)
      .where(eq(directCalls.id, callId))
      .limit(1);

    if (!call) return apiError("Call not found.", 404);
    if (call.callerId !== user.id && call.calleeId !== user.id) {
      return apiError("Forbidden.", 403);
    }

    if (
      call.status === "ringing" &&
      Date.now() - call.startedAt.getTime() > 45_000
    ) {
      const now = new Date();
      const [missedRow] = await db
        .update(directCalls)
        .set({ status: "missed", endedAt: now, updatedAt: now })
        .where(eq(directCalls.id, callId))
        .returning();
      const serializedMissed = serializeDirectCall(missedRow ?? call);
      void publishRealtimeEvent([call.callerId, call.calleeId], {
        type: "call:updated",
        call: serializedMissed,
      });
      after(async () => {
        const ct = call.callType === "video" ? "video" : "audio";
        const kl = ct === "video" ? "video call" : "voice call";
        await Promise.all([
          recordCallSummaryMessage(db, {
            conversationId: call.conversationId,
            mentorshipId: call.mentorshipId,
            actorId: call.callerId,
            callType: ct,
            status: "missed",
            durationSeconds: null,
            recipientIds: [call.callerId, call.calleeId],
          }),
          createNotification({
            userId: call.calleeId,
            type: "new_message",
            title: `Missed ${kl}`,
            message: `You missed a ${kl}. Tap to call back or message.`,
            relatedEntityId: call.conversationId,
            actionUrl: `/messages?chat=${call.conversationId}`,
          }),
        ]).catch(() => undefined);
      });
      return ok({ call: serializedMissed });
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
    const [call] = await db
      .select()
      .from(directCalls)
      .where(eq(directCalls.id, callId))
      .limit(1);

    if (!call) return apiError("Call not found.", 404);

    const isCaller = call.callerId === user.id;
    const isCallee = call.calleeId === user.id;
    if (!isCaller && !isCallee) return apiError("Forbidden.", 403);

    const { action, sdp, candidate, candidates } = parsed.data;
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

    if (
      action === "answer" &&
      call.status === "ringing" &&
      now.getTime() - call.startedAt.getTime() > 45_000
    ) {
      const [missedRow] = await db
        .update(directCalls)
        .set({ status: "missed", endedAt: now, updatedAt: now })
        .where(eq(directCalls.id, callId))
        .returning();
      emitCallUpdate(missedRow);
      return apiError("Call is no longer ringing.", 409);
    }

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
      const candidateBatch = [
        ...(candidates ?? []),
        ...(candidate ? [candidate] : []),
      ];
      if (candidateBatch.length === 0) {
        return apiError("ICE candidate payload required.", 400);
      }
      const serializedCandidates = JSON.stringify(candidateBatch);
      const [updated] = await db
        .update(directCalls)
        .set({
          ...(isCaller
            ? {
                callerCandidates: sql`${directCalls.callerCandidates} || ${serializedCandidates}::jsonb`,
              }
            : {
                calleeCandidates: sql`${directCalls.calleeCandidates} || ${serializedCandidates}::jsonb`,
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

      const serialized = emitCallUpdate(updated);
      const calleeName = `${user.firstName} ${user.lastName}`.trim() || "Your partner";

      after(async () => {
        await Promise.all([
          recordCallSummaryMessage(db, {
            conversationId: call.conversationId,
            mentorshipId: call.mentorshipId,
            actorId: user.id,
            callType,
            status: "declined",
            durationSeconds: null,
            recipientIds: [call.callerId, call.calleeId],
          }),
          createNotification({
            userId: call.callerId,
            type: "new_message",
            title: `${calleeName} declined your ${kindLabel}`,
            message: "Tap to send a message or schedule another time.",
            relatedEntityId: call.conversationId,
            actionUrl: `/messages?chat=${call.conversationId}`,
          }),
        ]).catch(() => undefined);
      });

      return ok({ call: serialized });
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

      const serialized = emitCallUpdate(updated);
      const callerName = `${user.firstName} ${user.lastName}`.trim();

      after(async () => {
        await Promise.all([
          recordCallSummaryMessage(db, {
            conversationId: call.conversationId,
            mentorshipId: call.mentorshipId,
            actorId: user.id,
            callType,
            status: "missed",
            durationSeconds: null,
            recipientIds: [call.callerId, call.calleeId],
          }),
          createNotification({
            userId: call.calleeId,
            type: "new_message",
            title: `Missed ${kindLabel} from ${callerName}`,
            message: `You missed a ${kindLabel} from ${callerName}.`,
            relatedEntityId: call.conversationId,
            actionUrl: `/messages?chat=${call.conversationId}`,
          }),
        ]).catch(() => undefined);
      });

      return ok({ call: serialized });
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

    const serialized = emitCallUpdate(updated);

    after(async () => {
      await Promise.all([
        recordCallSummaryMessage(db, {
          conversationId: call.conversationId,
          mentorshipId: call.mentorshipId,
          actorId: user.id,
          callType,
          status: nextStatus,
          durationSeconds,
          recipientIds: [call.callerId, call.calleeId],
        }),
        nextStatus === "cancelled"
          ? createNotification({
              userId: call.calleeId,
              type: "new_message",
              title: `Missed ${kindLabel} from ${user.firstName} ${user.lastName}`.trim(),
              message: `You missed a ${kindLabel} from ${user.firstName} ${user.lastName}`.trim() + ".",
              relatedEntityId: call.conversationId,
              actionUrl: `/messages?chat=${call.conversationId}`,
            })
          : Promise.resolve(),
      ]).catch(() => undefined);
    });

    return ok({ call: serialized });
  } catch (error) {
    return handleRouteError("calls/[callId]/PATCH", error);
  }
}
