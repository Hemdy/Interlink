import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, notifications } from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { z } from "zod";
import { apiError, ensureDatabaseConfigured, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getUnreadNotificationCount } from "@/lib/notifications/unread";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

const patchNotificationsSchema = z.object({
  notificationId: uuidSchema.optional(),
  notificationIds: z.array(uuidSchema).min(1).max(100).optional(),
  markAllRead: z.boolean().optional(),
  isRead: z.boolean().optional(),
});

const deleteNotificationsSchema = z.object({
  notificationId: uuidSchema.optional(),
  notificationIds: z.array(uuidSchema).min(1).max(100).optional(),
});

export async function GET(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const url = new URL(request.url);
  if (url.searchParams.get("summary") === "1") {
    const unreadCount = await getUnreadNotificationCount(user.id);
    return ok({ unreadCount });
  }

  const rows = await getDb()
    .select()
    .from(notifications)
    .where(eq(notifications.userId, user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(60);

  return ok({ notifications: rows });
}

export async function PATCH(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, patchNotificationsSchema);
  if (parsed.error) return parsed.error;

  const { notificationId, notificationIds, markAllRead, isRead } = parsed.data;
  const targetIsRead = typeof isRead === "boolean" ? isRead : true;
  const db = getDb();

  if (markAllRead) {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, user.id));
    const unreadCount = await getUnreadNotificationCount(user.id);
    void publishRealtimeEvent([user.id], { type: "notifications:sync", unreadCount });
    return ok({ updated: true, unreadCount });
  }

  if (notificationIds && notificationIds.length > 0) {
    await db
      .update(notifications)
      .set({ isRead: targetIsRead })
      .where(and(eq(notifications.userId, user.id), inArray(notifications.id, notificationIds)));
    const unreadCount = await getUnreadNotificationCount(user.id);
    void publishRealtimeEvent([user.id], { type: "notifications:sync", unreadCount });
    return ok({ updated: true, unreadCount });
  }

  if (notificationId) {
    await db
      .update(notifications)
      .set({ isRead: targetIsRead })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, user.id)));
    const unreadCount = await getUnreadNotificationCount(user.id);
    void publishRealtimeEvent([user.id], { type: "notifications:sync", unreadCount });
    return ok({ updated: true, unreadCount });
  }

  return apiError("Specify notificationId, notificationIds, or markAllRead: true.", 400);
}

export async function DELETE(request: Request) {
  const dbGuard = ensureDatabaseConfigured();
  if (dbGuard) return dbGuard;

  const user = await getCurrentUser();
  if (!user) return apiError("Authentication required.", 401);

  const parsed = await parseBody(request, deleteNotificationsSchema);
  if (parsed.error) return parsed.error;

  const { notificationId, notificationIds } = parsed.data;
  const db = getDb();

  if (notificationIds && notificationIds.length > 0) {
    await db
      .delete(notifications)
      .where(and(eq(notifications.userId, user.id), inArray(notifications.id, notificationIds)));
    const unreadCount = await getUnreadNotificationCount(user.id);
    void publishRealtimeEvent([user.id], { type: "notifications:sync", unreadCount });
    return ok({ deleted: true, unreadCount });
  }

  if (notificationId) {
    await db
      .delete(notifications)
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, user.id)));
    const unreadCount = await getUnreadNotificationCount(user.id);
    void publishRealtimeEvent([user.id], { type: "notifications:sync", unreadCount });
    return ok({ deleted: true, unreadCount });
  }

  return apiError("Specify notificationId or notificationIds to delete.", 400);
}
