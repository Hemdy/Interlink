import { eq } from "drizzle-orm";
import { getDb, mentorshipGroups } from "@interlink/database";
import { updateGroupSchema, uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  buildInstantGroupCallUrl,
  generateInviteCode,
  getActiveGroupRecipientIds,
  getMentorshipGroupDetail,
} from "@/features/groups/infrastructure/groupQueries";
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
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid group ID.", 400);

    const detail = await getMentorshipGroupDetail(id, user.id);
    if (!detail) return apiError("Group not found or access restricted.", 404);

    return ok(detail);
  } catch (error) {
    return handleRouteError("groups/[id]/GET", error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid group ID.", 400);

    const db = getDb();
    const [group] = await db
      .select()
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.id, id))
      .limit(1);

    if (!group) return apiError("Group not found.", 404);
    if (group.mentorId !== user.id) {
      return apiError("Only the group mentor administrator can manage this group.", 403);
    }

    const parsed = await parseBody(request, updateGroupSchema);
    if (parsed.error) return parsed.error;

    const d = parsed.data;
    const now = new Date();
    const updates: Partial<typeof mentorshipGroups.$inferInsert> = { updatedAt: now };

    if (d.name !== undefined) updates.name = d.name;
    if (d.description !== undefined) updates.description = d.description;
    if (d.topic !== undefined) updates.topic = d.topic;
    if (d.isDiscoverable !== undefined) updates.isDiscoverable = d.isDiscoverable;
    if (d.requireApproval !== undefined) updates.requireApproval = d.requireApproval;
    if (d.maxMembers !== undefined) updates.maxMembers = d.maxMembers;
    if (d.regenerateInvite) updates.inviteCode = generateInviteCode();

    if (d.callAction === "start") {
      updates.activeCallRoomUrl =
        d.callRoomUrl && d.callRoomUrl.trim()
          ? d.callRoomUrl.trim()
          : buildInstantGroupCallUrl(id);
      updates.activeCallTitle = d.callTitle?.trim() || `${group.name} Live Session`;
      updates.activeCallStartedAt = now;
      updates.activeCallScheduledFor = now;
    } else if (d.callAction === "schedule") {
      if (!d.callScheduledFor) {
        return apiError("Provide a date and time when scheduling a group call.", 400);
      }
      updates.activeCallRoomUrl =
        d.callRoomUrl && d.callRoomUrl.trim()
          ? d.callRoomUrl.trim()
          : buildInstantGroupCallUrl(id);
      updates.activeCallTitle = d.callTitle?.trim() || `${group.name} Scheduled Call`;
      updates.activeCallScheduledFor = new Date(d.callScheduledFor);
      updates.activeCallStartedAt = null;
    } else if (d.callAction === "end") {
      updates.activeCallRoomUrl = null;
      updates.activeCallTitle = null;
      updates.activeCallScheduledFor = null;
      updates.activeCallStartedAt = null;
    }

    const [updated] = await db
      .update(mentorshipGroups)
      .set(updates)
      .where(eq(mentorshipGroups.id, id))
      .returning();

    if (d.callAction === "start" || d.callAction === "schedule") {
      const recipientIds = await getActiveGroupRecipientIds(id, user.id);
      await Promise.all(
        recipientIds.map((memberId) =>
          createNotification({
            userId: memberId,
            type: "session_scheduled",
            title:
              d.callAction === "start"
                ? `Live group call started in ${group.name}`
                : `Group call scheduled in ${group.name}`,
            message: updated?.activeCallTitle || "Join your mentor and peers in the room.",
            relatedEntityId: group.id,
            actionUrl: `/groups/${group.id}`,
          }),
        ),
      );
      void publishRealtimeEvent([...recipientIds, user.id], {
        type: "group:updated",
        groupId: id,
        reason: "call",
      });
    } else {
      const recipientIds = await getActiveGroupRecipientIds(id, user.id);
      void publishRealtimeEvent([...recipientIds, user.id], {
        type: "group:updated",
        groupId: id,
        reason: d.callAction === "end" ? "call" : "settings",
      });
    }

    return ok({ group: updated });
  } catch (error) {
    return handleRouteError("groups/[id]/PATCH", error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) return apiError("Invalid group ID.", 400);

    const db = getDb();
    const [group] = await db
      .select({ id: mentorshipGroups.id, mentorId: mentorshipGroups.mentorId })
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.id, id))
      .limit(1);

    if (!group) return apiError("Group not found.", 404);
    if (group.mentorId !== user.id) {
      return apiError("Only the group mentor administrator can delete this group.", 403);
    }

    await db.delete(mentorshipGroups).where(eq(mentorshipGroups.id, id));
    return ok({ deleted: true });
  } catch (error) {
    return handleRouteError("groups/[id]/DELETE", error);
  }
}
