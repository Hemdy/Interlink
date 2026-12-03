import { EventEmitter } from "node:events";
import { createRealtimePgClient } from "@interlink/database";
import type { ChatMessageItem } from "@/features/messaging/ui/ConversationChatPanel";
import type { DirectCallRecord } from "@/features/messaging/infrastructure/conversationQueries";

export interface CallCallerMeta {
  id: string;
  firstName: string;
  lastName: string;
  profileImage?: string | null;
}

export type RealtimeEvent =
  | {
      type: "call:incoming";
      call: DirectCallRecord;
      caller: CallCallerMeta;
    }
  | {
      type: "call:updated";
      call: DirectCallRecord;
    }
  | {
      type: "dm:message";
      conversationId: string;
      message: ChatMessageItem;
    }
  | {
      type: "group:message";
      groupId: string;
      message: {
        id: string;
        groupId: string;
        senderId: string;
        senderName: string;
        senderImage: string | null;
        replyToMessageId: string | null;
        content: string;
        attachmentUrl: string | null;
        createdAt: string;
      };
    }
  | {
      type: "group:updated";
      groupId: string;
      reason: "settings" | "call" | "members";
    }
  | {
      type: "notifications:sync";
      unreadCount?: number;
    }
  | {
      type: "messages:unread";
      unreadCount?: number;
    };

interface BusEnvelope {
  targetUserIds: string[];
  event: RealtimeEvent;
  originInstanceId: string;
}

const PG_CHANNEL = "interlink_realtime";

const globalForRealtime = globalThis as unknown as {
  __interlinkRealtimeEmitter?: EventEmitter;
  __interlinkInstanceId?: string;
  __interlinkPgListenerStarted?: boolean;
};

const INSTANCE_ID =
  globalForRealtime.__interlinkInstanceId ??
  (globalForRealtime.__interlinkInstanceId = `${process.pid}-${Math.random().toString(36).slice(2, 9)}`);

function getEmitter(): EventEmitter {
  if (!globalForRealtime.__interlinkRealtimeEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(500);
    globalForRealtime.__interlinkRealtimeEmitter = emitter;
  }
  return globalForRealtime.__interlinkRealtimeEmitter;
}

function dispatchLocalEnvelope(envelope: BusEnvelope) {
  const emitter = getEmitter();
  for (const uid of new Set(envelope.targetUserIds)) {
    if (uid) {
      emitter.emit(`user:${uid}`, envelope.event);
    }
  }
}

/**
 * Best-effort PostgreSQL LISTEN bridge for cross-process / multi-worker fanout.
 * Falls back transparently to in-process delivery if unpooled WS isn't reachable.
 */
function ensurePgListenerStarted() {
  if (globalForRealtime.__interlinkPgListenerStarted) return;
  const testClient = createRealtimePgClient();
  if (!testClient) return;

  globalForRealtime.__interlinkPgListenerStarted = true;

  const startLoop = async () => {
    const client = testClient;
    try {
      await client.connect();
      client.on("notification", (msg: { channel?: string; payload?: string }) => {
        if (msg.channel !== PG_CHANNEL || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as BusEnvelope;
          if (parsed.originInstanceId === INSTANCE_ID) return;
          dispatchLocalEnvelope(parsed);
        } catch {
          // Ignore malformed notify payloads
        }
      });
      client.on("error", () => {
        globalForRealtime.__interlinkPgListenerStarted = false;
      });
      await client.query(`LISTEN ${PG_CHANNEL}`);
    } catch {
      globalForRealtime.__interlinkPgListenerStarted = false;
      await client.end().catch(() => undefined);
    }
  };

  void startLoop();
}

export function subscribeUserRealtime(
  userId: string,
  handler: (event: RealtimeEvent) => void,
): () => void {
  ensurePgListenerStarted();
  const emitter = getEmitter();
  const key = `user:${userId}`;
  emitter.on(key, handler);
  return () => {
    emitter.off(key, handler);
  };
}

export async function publishRealtimeEvent(
  targetUserIds: string[],
  event: RealtimeEvent,
): Promise<void> {
  const uniqueIds = Array.from(new Set(targetUserIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const envelope: BusEnvelope = {
    targetUserIds: uniqueIds,
    event,
    originInstanceId: INSTANCE_ID,
  };

  // Deliver immediately to local SSE subscribers (<1ms, 0 DB queries)
  dispatchLocalEnvelope(envelope);

  // Best-effort cross-process Postgres NOTIFY only if payload fits pg_notify 8KB limit
  const serialized = JSON.stringify(envelope);
  if (serialized.length <= 7500 && process.env.DATABASE_URL_UNPOOLED) {
    const client = createRealtimePgClient();
    if (!client) return;
    try {
      await client.connect();
      await client.query(`SELECT pg_notify($1, $2)`, [PG_CHANNEL, serialized]);
    } catch {
      // Ignore if Postgres NOTIFY unavailable; local + SSE reconnect handles sync
    } finally {
      await client.end().catch(() => undefined);
    }
  }
}
