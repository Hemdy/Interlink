export type OptimisticDeliveryStatus = "sending" | "sent" | "failed";

export interface OptimisticMessageFields {
  id: string;
  senderId: string;
  replyToMessageId?: string | null;
  content: string;
  attachmentUrl: string | null;
  createdAt: string;
  deliveryStatus?: OptimisticDeliveryStatus;
}

let tempMsgCounter = 0;

export function createTempMessageId(): string {
  tempMsgCounter = (tempMsgCounter + 1) % 1_000_000;
  return `temp-msg-${Date.now()}-${tempMsgCounter}`;
}

export function isTempMessageId(id: string): boolean {
  return id.startsWith("temp-msg-") || id.startsWith("failed-msg-");
}

function sameMessagePayload<T extends OptimisticMessageFields>(a: T, b: T): boolean {
  return (
    a.senderId === b.senderId &&
    a.content === b.content &&
    (a.attachmentUrl ?? null) === (b.attachmentUrl ?? null) &&
    (a.replyToMessageId ?? null) === (b.replyToMessageId ?? null)
  );
}

/**
 * Reconciles an HTTP POST confirmed message against local state, handling the
 * race where SSE already replaced or appended the real message before the HTTP
 * response finished parsing.
 */
export function reconcileConfirmedMessage<T extends OptimisticMessageFields>(
  list: T[],
  tempId: string,
  confirmed: T,
): T[] {
  const alreadyPresent = list.some((m) => m.id === confirmed.id);
  const confirmedWithStatus: T = { ...confirmed, deliveryStatus: "sent" };

  if (alreadyPresent) {
    return list
      .filter((m) => m.id !== tempId)
      .map((m) => (m.id === confirmed.id ? { ...m, ...confirmedWithStatus } : m));
  }

  let replaced = false;
  const next = list.map((m) => {
    if (m.id === tempId) {
      replaced = true;
      return confirmedWithStatus;
    }
    return m;
  });

  return replaced ? next : [...next, confirmedWithStatus];
}

/**
 * Marks an optimistic message as failed in place so the user sees an explicit
 * delivery indicator with a one-click retry action instead of losing text.
 */
export function markOptimisticMessageFailed<T extends OptimisticMessageFields>(
  list: T[],
  tempId: string,
): T[] {
  return list.map((m) =>
    m.id === tempId
      ? {
          ...m,
          id: m.id.startsWith("temp-msg-")
            ? `failed-msg-${m.id.slice("temp-msg-".length)}`
            : m.id,
          deliveryStatus: "failed" as const,
        }
      : m,
  );
}

/**
 * Reconciles an incoming SSE message event into local state, replacing the
 * earliest matching optimistic "sending" bubble from the same user in place
 * so SSE + optimistic UI never flash duplicates.
 */
export function reconcileRealtimeMessage<T extends OptimisticMessageFields>(
  list: T[],
  incoming: T,
  currentUserId: string,
): T[] {
  if (list.some((m) => m.id === incoming.id)) {
    return list;
  }

  const normalized: T = { ...incoming, deliveryStatus: "sent" };

  if (incoming.senderId === currentUserId) {
    const matchIndex = list.findIndex(
      (m) =>
        m.id.startsWith("temp-msg-") &&
        m.deliveryStatus !== "failed" &&
        sameMessagePayload(m, normalized),
    );
    if (matchIndex !== -1) {
      return list.map((m, idx) => (idx === matchIndex ? normalized : m));
    }
  }

  return [...list, normalized];
}
