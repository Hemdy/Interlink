import { and, eq } from "drizzle-orm";
import { getDb, mentorshipGroupMembers, mentorshipGroups } from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getActiveGroupRecipientIds } from "@/features/groups/infrastructure/groupQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ id: string; memberId: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id, memberId } = await context.params;
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(memberId).success) {
      return apiError("Invalid ID.", 400);
    }

    const db = getDb();
    const [group] = await db
      .select()
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.id, id))
      .limit(1);

    if (!group) return apiError("Group not found.", 404);
    if (group.mentorId !== user.id) {
      return apiError("Only the group mentor administrator can accept members.", 403);
    }

    const [updated] = await db
      .update(mentorshipGroupMembers)
      .set({ status: "active", joinedAt: new Date() })
      .where(
        and(
          eq(mentorshipGroupMembers.id, memberId),
          eq(mentorshipGroupMembers.groupId, id),
        ),
      )
      .returning();

    if (!updated) return apiError("Membership request not found.", 404);

    await createNotification({
      userId: updated.userId,
      type: "request_accepted",
      title: `Approved for ${group.name}`,
      message: "Your mentor approved your request to join the group room.",
      relatedEntityId: group.id,
      actionUrl: `/groups/${group.id}`,
    });

    const recipientIds = await getActiveGroupRecipientIds(id, user.id);
    void publishRealtimeEvent([group.mentorId, ...recipientIds, updated.userId], {
      type: "group:updated",
      groupId: id,
      reason: "members",
    });

    return ok({ member: updated });
  } catch (error) {
    return handleRouteError("groups/[id]/members/[memberId]/PATCH", error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; memberId: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id, memberId } = await context.params;
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(memberId).success) {
      return apiError("Invalid ID.", 400);
    }

    const db = getDb();
    const [group] = await db
      .select()
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.id, id))
      .limit(1);

    if (!group) return apiError("Group not found.", 404);

    const [member] = await db
      .select()
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.id, memberId),
          eq(mentorshipGroupMembers.groupId, id),
        ),
      )
      .limit(1);

    if (!member) return apiError("Member not found.", 404);
    if (member.userId === group.mentorId) {
      return apiError("Group mentor administrator cannot be removed.", 409);
    }

    const isAdmin = group.mentorId === user.id;
    const isSelfLeave = member.userId === user.id;
    if (!isAdmin && !isSelfLeave) {
      return apiError("Forbidden.", 403);
    }

    await db
      .delete(mentorshipGroupMembers)
      .where(eq(mentorshipGroupMembers.id, member.id));

    const recipientIds = await getActiveGroupRecipientIds(id, user.id);
    void publishRealtimeEvent([group.mentorId, ...recipientIds, member.userId], {
      type: "group:updated",
      groupId: id,
      reason: "members",
    });

    return ok({ removed: true });
  } catch (error) {
    return handleRouteError("groups/[id]/members/[memberId]/DELETE", error);
  }
}
