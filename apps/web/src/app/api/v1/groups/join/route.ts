import { and, eq } from "drizzle-orm";
import { getDb, mentorshipGroupMembers, mentorshipGroups } from "@interlink/database";
import { joinGroupByInviteSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getActiveGroupRecipientIds } from "@/features/groups/infrastructure/groupQueries";
import { createNotification } from "@/lib/notifications/service";
import { publishRealtimeEvent } from "@/lib/realtime/bus";

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const parsed = await parseBody(request, joinGroupByInviteSchema);
    if (parsed.error) return parsed.error;

    const rawInput = parsed.data.inviteCode.trim();
    const extracted = rawInput.includes("/")
      ? rawInput.split("/").filter(Boolean).pop() ?? rawInput
      : rawInput;
    const code = extracted.trim().toUpperCase();

    const db = getDb();
    const [group] = await db
      .select()
      .from(mentorshipGroups)
      .where(eq(mentorshipGroups.inviteCode, code))
      .limit(1);

    if (!group) {
      return apiError("Invalid or expired mentorship group invite link.", 404);
    }

    if (group.mentorId === user.id) {
      return ok({ groupId: group.id, status: "active" });
    }

    const [existing] = await db
      .select()
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.groupId, group.id),
          eq(mentorshipGroupMembers.userId, user.id),
        ),
      )
      .limit(1);

    if (existing?.status === "active") {
      return ok({ groupId: group.id, status: "active" });
    }

    const activeMembers = await db
      .select({ id: mentorshipGroupMembers.id })
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.groupId, group.id),
          eq(mentorshipGroupMembers.status, "active"),
        ),
      );

    if (activeMembers.length >= group.maxMembers) {
      return apiError("This mentorship group has reached its maximum capacity.", 409);
    }

    if (existing) {
      await db
        .update(mentorshipGroupMembers)
        .set({ status: "active", joinedAt: new Date() })
        .where(eq(mentorshipGroupMembers.id, existing.id));
    } else {
      await db.insert(mentorshipGroupMembers).values({
        groupId: group.id,
        userId: user.id,
        role: "member",
        status: "active",
      });
    }

    await db
      .update(mentorshipGroups)
      .set({ updatedAt: new Date() })
      .where(eq(mentorshipGroups.id, group.id));

    await createNotification({
      userId: group.mentorId,
      type: "request_accepted",
      title: `${user.firstName} joined ${group.name}`,
      message: "Joined via your mentorship group invite link.",
      relatedEntityId: group.id,
      actionUrl: `/groups/${group.id}`,
    });

    const recipientIds = await getActiveGroupRecipientIds(group.id, user.id);
    void publishRealtimeEvent([group.mentorId, ...recipientIds, user.id], {
      type: "group:updated",
      groupId: group.id,
      reason: "members",
    });

    return ok({ groupId: group.id, status: "active" });
  } catch (error) {
    return handleRouteError("groups/join", error);
  }
}
