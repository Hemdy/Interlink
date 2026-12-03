import { and, count, desc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import {
  conversations,
  directCalls,
  getDb,
  isDatabaseConfigured,
  mentorships,
  messages,
  users,
  type CallIceCandidatePayload,
  type CallSdpPayload,
  type Database,
} from "@interlink/database";
import { getMentorshipForParticipant } from "@/features/mentorships/infrastructure/mentorshipQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export interface DirectCallRecord {
  id: string;
  conversationId: string;
  mentorshipId: string;
  callerId: string;
  calleeId: string;
  callType: "audio" | "video";
  status: "ringing" | "active" | "ended" | "declined" | "missed" | "cancelled";
  offerSdp: CallSdpPayload | null;
  answerSdp: CallSdpPayload | null;
  callerCandidates: CallIceCandidatePayload[];
  calleeCandidates: CallIceCandidatePayload[];
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  durationSeconds: number | null;
}

export function serializeDirectCall(row: typeof directCalls.$inferSelect): DirectCallRecord {
  return {
    id: row.id,
    conversationId: row.conversationId,
    mentorshipId: row.mentorshipId,
    callerId: row.callerId,
    calleeId: row.calleeId,
    callType: row.callType === "video" ? "video" : "audio",
    status: row.status as DirectCallRecord["status"],
    offerSdp: row.offerSdp ?? null,
    answerSdp: row.answerSdp ?? null,
    callerCandidates: row.callerCandidates ?? [],
    calleeCandidates: row.calleeCandidates ?? [],
    startedAt: row.startedAt.toISOString(),
    answeredAt: row.answeredAt ? row.answeredAt.toISOString() : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    endedBy: row.endedBy ?? null,
    durationSeconds: row.durationSeconds ?? null,
  };
}

export function formatCallDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatCallHistoryText(
  callType: "audio" | "video",
  status: string,
  durationSeconds: number | null,
): string {
  const kindLabel = callType === "video" ? "Video call" : "Voice call";
  if (status === "ended" && durationSeconds !== null && durationSeconds >= 0) {
    return `${kindLabel} · ${formatCallDurationLabel(durationSeconds)}`;
  }
  if (status === "declined") {
    return `${kindLabel} declined`;
  }
  if (status === "missed" || status === "cancelled") {
    return `Missed ${kindLabel.toLowerCase()}`;
  }
  return `${kindLabel} ended`;
}

export async function recordCallSummaryMessage(
  db: Database,
  params: {
    conversationId: string;
    mentorshipId: string;
    actorId: string;
    callType: "audio" | "video";
    status: string;
    durationSeconds: number | null;
    recipientIds?: string[];
  },
) {
  const now = new Date();
  const content = formatCallHistoryText(
    params.callType,
    params.status,
    params.durationSeconds,
  );

  const [inserted] = await db
    .insert(messages)
    .values({
      conversationId: params.conversationId,
      senderId: params.actorId,
      content,
    })
    .returning();

  await db
    .update(conversations)
    .set({ updatedAt: now })
    .where(eq(conversations.id, params.conversationId));

  await db
    .update(mentorships)
    .set({ lastActivityAt: now, updatedAt: now })
    .where(eq(mentorships.id, params.mentorshipId));

  if (inserted && params.recipientIds && params.recipientIds.length > 0) {
    void publishRealtimeEvent(params.recipientIds, {
      type: "dm:message",
      conversationId: params.conversationId,
      message: {
        id: inserted.id,
        senderId: inserted.senderId,
        replyToMessageId: inserted.replyToMessageId ?? null,
        content: inserted.content,
        attachmentUrl: inserted.attachmentUrl,
        createdAt: inserted.createdAt.toISOString(),
      },
    });
  }
}

export async function expireStaleRingingCalls(db: Database, scopedUserId?: string) {
  const cutoff = new Date(Date.now() - 45_000);
  const scopeCond = scopedUserId
    ? and(
        eq(directCalls.status, "ringing"),
        lt(directCalls.startedAt, cutoff),
        or(eq(directCalls.calleeId, scopedUserId), eq(directCalls.callerId, scopedUserId)),
      )
    : and(eq(directCalls.status, "ringing"), lt(directCalls.startedAt, cutoff));

  // Avoid write locks on empty scans
  const [candidate] = await db
    .select({ id: directCalls.id })
    .from(directCalls)
    .where(scopeCond)
    .limit(1);
  if (!candidate) return;

  const expired = await db
    .update(directCalls)
    .set({
      status: "missed",
      endedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(scopeCond)
    .returning();

  for (const row of expired) {
    const [caller] = await db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, row.callerId))
      .limit(1);

    const callerName = caller ? `${caller.firstName} ${caller.lastName}`.trim() : "Your partner";
    const kindLabel = row.callType === "video" ? "video call" : "voice call";

    await recordCallSummaryMessage(db, {
      conversationId: row.conversationId,
      mentorshipId: row.mentorshipId,
      actorId: row.callerId,
      callType: row.callType === "video" ? "video" : "audio",
      status: "missed",
      durationSeconds: null,
      recipientIds: [row.callerId, row.calleeId],
    });

    void publishRealtimeEvent([row.callerId, row.calleeId], {
      type: "call:updated",
      call: serializeDirectCall(row),
    });

    await createNotification({
      userId: row.calleeId,
      type: "new_message",
      title: `Missed ${kindLabel} from ${callerName}`,
      message: `Tap to return the ${kindLabel} in your private conversation.`,
      relatedEntityId: row.conversationId,
      actionUrl: `/messages?chat=${row.conversationId}`,
    });
  }
}

export async function countUserUnreadMessages(userId: string): Promise<number> {
  if (!isDatabaseConfigured()) return 0;
  const db = getDb();
  const userMentorships = await db
    .select({ id: mentorships.id })
    .from(mentorships)
    .where(or(eq(mentorships.mentorId, userId), eq(mentorships.menteeId, userId)));
  if (userMentorships.length === 0) return 0;

  const convRows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(inArray(conversations.mentorshipId, userMentorships.map((m) => m.id)));
  if (convRows.length === 0) return 0;

  const [row] = await db
    .select({ total: count() })
    .from(messages)
    .where(
      and(
        inArray(messages.conversationId, convRows.map((c) => c.id)),
        ne(messages.senderId, userId),
        isNull(messages.readAt),
      ),
    );
  return Number(row?.total ?? 0);
}

export async function findOrCreateDirectConversation(
  viewerId: string,
  opts: { mentorshipId?: string; partnerId?: string },
): Promise<{
  conversationId: string;
  mentorshipId: string;
  partnerId: string;
} | null> {
  if (!isDatabaseConfigured()) return null;
  const db = getDb();

  let targetPartnerId = opts.partnerId?.trim() || "";
  let anchorMentorshipId = opts.mentorshipId?.trim() || "";

  if (anchorMentorshipId) {
    const mentorship = await getMentorshipForParticipant(anchorMentorshipId, viewerId);
    if (!mentorship) return null;
    targetPartnerId =
      mentorship.mentorId === viewerId ? mentorship.menteeId : mentorship.mentorId;
  }

  if (!targetPartnerId || targetPartnerId === viewerId) return null;

  // Fetch all mentorships shared between viewerId and targetPartnerId so we never create duplicate DMs
  const sharedMentorships = await db
    .select()
    .from(mentorships)
    .where(
      or(
        and(eq(mentorships.mentorId, viewerId), eq(mentorships.menteeId, targetPartnerId)),
        and(eq(mentorships.mentorId, targetPartnerId), eq(mentorships.menteeId, viewerId)),
      ),
    )
    .orderBy(desc(mentorships.lastActivityAt));

  if (sharedMentorships.length === 0) return null;

  if (!anchorMentorshipId) {
    const activeMatch =
      sharedMentorships.find((m) => m.status === "active") ?? sharedMentorships[0];
    anchorMentorshipId = activeMatch!.id;
  }

  const sharedMentorshipIds = sharedMentorships.map((m) => m.id);
  const existingConvs = await db
    .select()
    .from(conversations)
    .where(inArray(conversations.mentorshipId, sharedMentorshipIds))
    .orderBy(desc(conversations.updatedAt));

  if (existingConvs.length > 0) {
    // Prefer an existing conversation that already carries message history (or matches anchorMentorshipId)
    const convIds = existingConvs.map((c) => c.id);
    const msgCounts = await db
      .select({ conversationId: messages.conversationId, total: count() })
      .from(messages)
      .where(inArray(messages.conversationId, convIds))
      .groupBy(messages.conversationId);

    const countMap = new Map(msgCounts.map((r) => [r.conversationId, Number(r.total ?? 0)]));
    const preferred =
      existingConvs.find((c) => (countMap.get(c.id) ?? 0) > 0) ??
      existingConvs.find((c) => c.mentorshipId === anchorMentorshipId) ??
      existingConvs[0]!;

    return {
      conversationId: preferred.id,
      mentorshipId: preferred.mentorshipId,
      partnerId: targetPartnerId,
    };
  }

  await db
    .insert(conversations)
    .values({ mentorshipId: anchorMentorshipId })
    .onConflictDoNothing({ target: conversations.mentorshipId });

  const [createdOrExisting] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.mentorshipId, anchorMentorshipId))
    .limit(1);

  if (!createdOrExisting) return null;

  return {
    conversationId: createdOrExisting.id,
    mentorshipId: createdOrExisting.mentorshipId,
    partnerId: targetPartnerId,
  };
}

export async function listCanonicalUserThreads(userId: string) {
  if (!isDatabaseConfigured()) {
    return { threads: [], mentorshipToConversation: new Map<string, string>(), totalUnreadMessages: 0 };
  }

  const db = getDb();
  const userMentorships = await db
    .select()
    .from(mentorships)
    .where(or(eq(mentorships.mentorId, userId), eq(mentorships.menteeId, userId)))
    .orderBy(desc(mentorships.lastActivityAt));

  if (userMentorships.length === 0) {
    return { threads: [], mentorshipToConversation: new Map<string, string>(), totalUnreadMessages: 0 };
  }

  const mentorshipIds = userMentorships.map((m) => m.id);
  const existingConvRows = await db
    .select()
    .from(conversations)
    .where(inArray(conversations.mentorshipId, mentorshipIds))
    .orderBy(desc(conversations.updatedAt));

  // Ensure every active mentorship has at least one conversation if none exists yet for that partner pair
  const partnerHasConversation = new Set<string>();
  const mentorshipMap = new Map(userMentorships.map((m) => [m.id, m]));

  for (const conv of existingConvRows) {
    const m = mentorshipMap.get(conv.mentorshipId);
    if (m) {
      const pid = m.mentorId === userId ? m.menteeId : m.mentorId;
      partnerHasConversation.add(pid);
    }
  }

  for (const m of userMentorships) {
    const pid = m.mentorId === userId ? m.menteeId : m.mentorId;
    if (!partnerHasConversation.has(pid) && m.status === "active") {
      await db
        .insert(conversations)
        .values({ mentorshipId: m.id })
        .onConflictDoNothing({ target: conversations.mentorshipId });
      partnerHasConversation.add(pid);
    }
  }

  const convRows = await db
    .select()
    .from(conversations)
    .where(inArray(conversations.mentorshipId, mentorshipIds))
    .orderBy(desc(conversations.updatedAt));

  const partnerIds = Array.from(
    new Set(userMentorships.map((m) => (m.mentorId === userId ? m.menteeId : m.mentorId))),
  );

  const partners =
    partnerIds.length > 0
      ? await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImage: users.profileImage,
          })
          .from(users)
          .where(inArray(users.id, partnerIds))
      : [];

  const partnerMap = new Map(partners.map((p) => [p.id, p]));

  const hydrated = await Promise.all(
    convRows.map(async (conv) => {
      const m = mentorshipMap.get(conv.mentorshipId);
      const partnerId = m ? (m.mentorId === userId ? m.menteeId : m.mentorId) : "";
      const [[lastMessage], [unreadRow]] = await Promise.all([
        db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, conv.id))
          .orderBy(desc(messages.createdAt))
          .limit(1),
        db
          .select({ total: count() })
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, conv.id),
              ne(messages.senderId, userId),
              isNull(messages.readAt),
            ),
          ),
      ]);

      return {
        conversationId: conv.id,
        mentorshipId: conv.mentorshipId,
        mentorshipStatus: m?.status ?? "active",
        partnerId,
        updatedAt: conv.updatedAt.toISOString(),
        partner: partnerMap.get(partnerId) ?? null,
        lastMessage: lastMessage
          ? {
              id: lastMessage.id,
              senderId: lastMessage.senderId,
              replyToMessageId: lastMessage.replyToMessageId ?? null,
              content: lastMessage.content,
              attachmentUrl: lastMessage.attachmentUrl,
              createdAt: lastMessage.createdAt.toISOString(),
            }
          : null,
        unreadCount: Number(unreadRow?.total ?? 0),
      };
    }),
  );

  // Deduplicate by partnerId so a mentor & mentee always continue their single existing DM thread
  const byPartner = new Map<string, (typeof hydrated)[number]>();
  const mentorshipToConversation = new Map<string, string>();

  for (const item of hydrated) {
    const key = item.partnerId || item.conversationId;
    const current = byPartner.get(key);
    if (!current) {
      byPartner.set(key, item);
      continue;
    }

    const currentScore =
      (current.lastMessage ? 10 : 0) + (current.mentorshipStatus === "active" ? 5 : 0);
    const nextScore =
      (item.lastMessage ? 10 : 0) + (item.mentorshipStatus === "active" ? 5 : 0);

    if (nextScore > currentScore) {
      byPartner.set(key, {
        ...item,
        unreadCount: item.unreadCount + current.unreadCount,
      });
    } else {
      byPartner.set(key, {
        ...current,
        unreadCount: current.unreadCount + item.unreadCount,
      });
    }
  }

  const threads = Array.from(byPartner.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  for (const m of userMentorships) {
    const partnerId = m.mentorId === userId ? m.menteeId : m.mentorId;
    const canonical = byPartner.get(partnerId);
    if (canonical) {
      mentorshipToConversation.set(m.id, canonical.conversationId);
    }
  }

  const totalUnreadMessages = threads.reduce((sum, item) => sum + item.unreadCount, 0);

  return {
    threads,
    mentorshipToConversation,
    totalUnreadMessages,
  };
}
