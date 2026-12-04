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
    }
  | {
      type: "realtime:ready";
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
  __interlinkPgNotifyClient?: ReturnType<typeof createRealtimePgClient> | null;
  __interlinkPgNotifyQueue?: Promise<void>;
  __interlinkPgNotifyConnectPromise?: Promise<ReturnType<typeof createRealtimePgClient> | null> | null;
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Realtime PG notify timeout"));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function getPgNotifyClient() {
  if (globalForRealtime.__interlinkPgNotifyClient) {
    return globalForRealtime.__interlinkPgNotifyClient;
  }
  if (globalForRealtime.__interlinkPgNotifyConnectPromise) {
    return globalForRealtime.__interlinkPgNotifyConnectPromise;
  }
  const client = createRealtimePgClient();
  if (!client) return null;

  const connectPromise = (async () => {
    try {
      client.on("error", () => {
        if (globalForRealtime.__interlinkPgNotifyClient === client) {
          globalForRealtime.__interlinkPgNotifyClient = null;
        }
      });
      client.on("end", () => {
        if (globalForRealtime.__interlinkPgNotifyClient === client) {
          globalForRealtime.__interlinkPgNotifyClient = null;
        }
      });
      await withTimeout(client.connect(), 2500);
      globalForRealtime.__interlinkPgNotifyClient = client;
      return client;
    } catch {
      await client.end().catch(() => undefined);
      globalForRealtime.__interlinkPgNotifyClient = null;
      return null;
    } finally {
      globalForRealtime.__interlinkPgNotifyConnectPromise = null;
    }
  })();

  globalForRealtime.__interlinkPgNotifyConnectPromise = connectPromise;
  return connectPromise;
}

function enqueuePgNotify(serialized: string): void {
  const prev = globalForRealtime.__interlinkPgNotifyQueue ?? Promise.resolve();
  globalForRealtime.__interlinkPgNotifyQueue = prev
    .catch(() => undefined)
    .then(async () => {
      const client = await getPgNotifyClient();
      if (!client) return;
      try {
        await withTimeout(client.query(`SELECT pg_notify($1, $2)`, [PG_CHANNEL, serialized]), 2000);
      } catch {
        globalForRealtime.__interlinkPgNotifyClient = null;
        await client.end().catch(() => undefined);
      }
    });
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

  // Best-effort cross-process Postgres NOTIFY without blocking the request path
  if (process.env.DATABASE_URL_UNPOOLED) {
    const serialized = JSON.stringify(envelope);
    if (serialized.length <= 7500) {
      enqueuePgNotify(serialized);
    }
  }
}
