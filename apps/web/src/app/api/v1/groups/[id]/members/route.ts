import { and, eq } from "drizzle-orm";
import { hasEntitlement, resolveUserEntitlements } from "@interlink/billing";
import {
  getDb,
  mentorshipGroupMembers,
  mentorshipGroups,
  mentorshipTransactions,
} from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getActiveGroupRecipientIds } from "@/features/groups/infrastructure/groupQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export async function POST(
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
      .select()
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.id, id))
      .limit(1);

    if (!group) return apiError("Group not found.", 404);
    if (!group.isDiscoverable && group.mentorId !== user.id) {
      return apiError("This group requires a direct invitation link.", 403);
    }

    if (group.isPremiumOnly && group.mentorId !== user.id) {
      const entitlements = await resolveUserEntitlements(user.id);
      if (!hasEntitlement(entitlements, "mentee.premium_communities")) {
        return apiError(
          "This premium community requires Interlink Plus, Pro, or an Organisation membership.",
          402,
        );
      }
    }

    if (group.isPaid && group.priceCents > 0 && group.mentorId !== user.id) {
      const [paidCohortTx] = await db
        .select({ id: mentorshipTransactions.id })
        .from(mentorshipTransactions)
        .where(
          and(
            eq(mentorshipTransactions.groupId, id),
            eq(mentorshipTransactions.menteeId, user.id),
            eq(mentorshipTransactions.status, "completed"),
          ),
        )
        .limit(1);

      if (!paidCohortTx) {
        return apiError(
          "Paid cohort enrollment requires verified checkout payment first.",
          402,
        );
      }
    }

    const [existing] = await db
      .select()
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.groupId, id),
          eq(mentorshipGroupMembers.userId, user.id),
        ),
      )
      .limit(1);

    if (existing) {
      return ok({ status: existing.status, groupId: id });
    }

    const activeMembers = await db
      .select({ id: mentorshipGroupMembers.id })
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.groupId, id),
          eq(mentorshipGroupMembers.status, "active"),
        ),
      );

    if (activeMembers.length >= group.maxMembers) {
      return apiError("This mentorship group is full.", 409);
    }

    const nextStatus = group.requireApproval ? "pending" : "active";

    await db.insert(mentorshipGroupMembers).values({
      groupId: id,
      userId: user.id,
      role: "member",
      status: nextStatus,
    });

    await db
      .update(mentorshipGroups)
      .set({ updatedAt: new Date() })
      .where(eq(mentorshipGroups.id, id));

    await createNotification({
      userId: group.mentorId,
      type: nextStatus === "pending" ? "request_received" : "request_accepted",
      title:
        nextStatus === "pending"
          ? `${user.firstName} requested to join ${group.name}`
          : `${user.firstName} joined ${group.name}`,
      message:
        nextStatus === "pending"
          ? "Review and accept pending group requests in your room."
          : "A new mentee joined your mentorship group.",
      relatedEntityId: group.id,
      actionUrl: `/groups/${group.id}`,
    });

    const recipientIds = await getActiveGroupRecipientIds(id, user.id);
    void publishRealtimeEvent([group.mentorId, ...recipientIds, user.id], {
      type: "group:updated",
      groupId: id,
      reason: "members",
    });

    return ok({ status: nextStatus, groupId: id });
  } catch (error) {
    return handleRouteError("groups/[id]/members/POST", error);
  }
}
