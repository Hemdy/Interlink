import { createGroupSchema } from "@interlink/validation";
import { hasEntitlement, resolveUserEntitlements } from "@interlink/billing";
import { getDb, mentorshipGroupMembers, mentorshipGroups } from "@interlink/database";
import {
  apiError,
  created,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  generateInviteCode,
  listMentorshipGroupsForUser,
} from "@/features/groups/infrastructure/groupQueries";

export async function GET() {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const data = await listMentorshipGroupsForUser(user.id);
    return ok(data);
  } catch (error) {
    return handleRouteError("groups/GET", error);
  }
}

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    if (!user.roles.includes("mentor")) {
      return apiError("Only mentors can create and administer mentorship groups.", 403);
    }

    const parsed = await parseBody(request, createGroupSchema);
    if (parsed.error) return parsed.error;

    if (parsed.data.isPaid || parsed.data.groupKind === "cohort") {
      const entitlements = await resolveUserEntitlements(user.id);
      if (!hasEntitlement(entitlements, "mentor.group_mentorship_tools")) {
        return apiError(
          "Paid group mentorship and cohorts require Interlink Pro (12% commission & creator tools).",
          402,
        );
      }
      if (parsed.data.isPaid && parsed.data.priceCents < 100) {
        return apiError("Paid cohorts require a price of at least $1.00.", 400);
      }
    }

    const db = getDb();
    const inviteCode = generateInviteCode();

    const [group] = await db
      .insert(mentorshipGroups)
      .values({
        mentorId: user.id,
        name: parsed.data.name,
        description: parsed.data.description,
        topic: parsed.data.topic,
        groupKind: parsed.data.groupKind,
        isPaid: parsed.data.isPaid,
        priceCents: parsed.data.isPaid ? parsed.data.priceCents : 0,
        currency: parsed.data.currency,
        isPremiumOnly: parsed.data.isPremiumOnly,
        inviteCode,
        isDiscoverable: parsed.data.isDiscoverable,
        requireApproval: parsed.data.requireApproval,
        maxMembers: parsed.data.maxMembers,
      })
      .returning();

    if (group) {
      await db.insert(mentorshipGroupMembers).values({
        groupId: group.id,
        userId: user.id,
        role: "admin",
        status: "active",
      });
    }

    return created({ group });
  } catch (error) {
    return handleRouteError("groups/POST", error);
  }
}
