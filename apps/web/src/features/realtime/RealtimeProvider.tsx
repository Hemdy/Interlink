"use client";

import React, { createContext, useContext, useEffect, useMemo, useRef } from "react";
import type { RealtimeEvent } from "@/lib/realtime/bus";
import {
  setOptimisticUnreadMessages,
  setOptimisticUnreadNotifications,
} from "@/features/pwa/useNavigationMode";

type RealtimeListener = (event: RealtimeEvent) => void;

interface RealtimeContextValue {
  subscribe: (listener: RealtimeListener) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({
  userId,
  children,
}: {
  userId: string;
  children: React.ReactNode;
}) {
  const listenersRef = useRef<Set<RealtimeListener>>(new Set());

  useEffect(() => {
    if (!userId || typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    let source: EventSource | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed || source) return;
      source = new EventSource("/api/v1/realtime/stream");

      source.addEventListener("message", (evt) => {
        try {
          const parsed = JSON.parse(String((evt as MessageEvent).data)) as RealtimeEvent;

          if (parsed.type === "notifications:sync") {
            if (typeof parsed.unreadCount === "number") {
              setOptimisticUnreadNotifications(parsed.unreadCount);
            } else {
              void fetch("/api/v1/notifications?summary=1", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .then((j: { data?: { unreadCount?: number } } | null) => {
                  if (typeof j?.data?.unreadCount === "number") {
                    setOptimisticUnreadNotifications(j.data.unreadCount);
                  }
                })
                .catch(() => undefined);
            }
          } else if (parsed.type === "messages:unread") {
            if (typeof parsed.unreadCount === "number") {
              setOptimisticUnreadMessages(parsed.unreadCount);
            } else {
              void fetch("/api/v1/conversations?summary=1", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .then((j: { data?: { totalUnreadMessages?: number } } | null) => {
                  if (typeof j?.data?.totalUnreadMessages === "number") {
                    setOptimisticUnreadMessages(j.data.totalUnreadMessages);
                  }
                })
                .catch(() => undefined);
            }
          }

          for (const listener of listenersRef.current) {
            listener(parsed);
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });
    };

    const disconnect = () => {
      if (source) {
        source.close();
        source = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        connect();
      } else {
        disconnect();
      }
    };

    if (document.visibilityState === "visible") {
      connect();
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      disconnect();
    };
  }, [userId]);

  const contextValue = useMemo<RealtimeContextValue>(
    () => ({
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
    }),
    [],
  );

  return (
    <RealtimeContext.Provider value={contextValue}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtimeSubscription(handler: RealtimeListener) {
  const ctx = useContext(RealtimeContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!ctx) return;
    return ctx.subscribe((event) => handlerRef.current(event));
  }, [ctx]);
}
