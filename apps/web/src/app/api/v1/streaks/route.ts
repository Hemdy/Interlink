import { eq } from "drizzle-orm";
import { getDb, mentorshipGoals, mentorships } from "@interlink/database";
import { submitStreakActivitySchema } from "@interlink/validation";
import {
  apiError,
  created,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getLocalDateKey } from "@/features/streaks/domain/streakEngine";
import {
  getOrCreateStreakSettings,
  getStreakDetailsForUser,
  recordIndividualQualifyingActivity,
  recordPartnershipQualifyingActivity,
} from "@/features/streaks/infrastructure/streakService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const details = await getStreakDetailsForUser(user.id);
    const response = ok(details);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (err) {
    return handleRouteError("streaks/GET", err);
  }
}

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const parsed = await parseBody(request, submitStreakActivitySchema);
    if (parsed.error) return parsed.error;

    const settings = await getOrCreateStreakSettings(user.id);
    const now = new Date();
    const dayKey = getLocalDateKey(now, settings.timezone);
    const db = getDb();

    if (parsed.data.kind === "learning_module_completed") {
      const { summary, recorded } = await recordIndividualQualifyingActivity({
        userId: user.id,
        activityType: "learning_module_completed",
        sourceEntityType: "learning_module",
        sourceEntityId: parsed.data.moduleSlug,
        idempotencyKey: `ind:module:${parsed.data.moduleSlug}:${user.id}:${dayKey}`,
        occurredAt: now,
        metadata: {
          moduleTitle: parsed.data.moduleTitle,
          takeaway: parsed.data.takeaway,
        },
      });

      return created({ recorded, individual: summary });
    }

    // kind === "learning_reflection"
    let verifiedMentorshipId: string | null = null;
    if (parsed.data.mentorshipId) {
      const [mentorship] = await db
        .select()
        .from(mentorships)
        .where(eq(mentorships.id, parsed.data.mentorshipId))
        .limit(1);

      if (
        !mentorship ||
        (mentorship.mentorId !== user.id && mentorship.menteeId !== user.id)
      ) {
        return apiError("Forbidden mentorship reference.", 403);
      }
      verifiedMentorshipId = mentorship.id;

      if (parsed.data.goalId) {
        const [goal] = await db
          .select({ id: mentorshipGoals.id, mentorshipId: mentorshipGoals.mentorshipId })
          .from(mentorshipGoals)
          .where(eq(mentorshipGoals.id, parsed.data.goalId))
          .limit(1);

        if (!goal || goal.mentorshipId !== mentorship.id) {
          return apiError("Invalid goal reference for this mentorship.", 400);
        }
      }
    }

    const reflectionKey = `${user.id}:${dayKey}:${parsed.data.title.toLowerCase().slice(0, 60)}`;
    const { summary, recorded } = await recordIndividualQualifyingActivity({
      userId: user.id,
      activityType: "learning_reflection_submitted",
      sourceEntityType: "learning_reflection",
      sourceEntityId: parsed.data.goalId ?? verifiedMentorshipId ?? dayKey,
      idempotencyKey: `ind:reflection:${reflectionKey}`,
      occurredAt: now,
      metadata: {
        title: parsed.data.title,
        excerpt: parsed.data.reflectionText.slice(0, 240),
        mentorshipId: verifiedMentorshipId,
      },
    });

    let partnershipUpdated = false;
    if (verifiedMentorshipId) {
      const [mentorship] = await db
        .select()
        .from(mentorships)
        .where(eq(mentorships.id, verifiedMentorshipId))
        .limit(1);

      if (mentorship && mentorship.status === "active" && mentorship.menteeId === user.id) {
        const pRes = await recordPartnershipQualifyingActivity({
          mentorshipId: mentorship.id,
          actorUserId: user.id,
          activityType: "feedback_reflection_submitted",
          sourceEntityType: "learning_reflection",
          sourceEntityId: parsed.data.goalId ?? dayKey,
          idempotencyKey: `part:reflection:${mentorship.id}:${user.id}:${dayKey}`,
          occurredAt: now,
          metadata: { title: parsed.data.title },
        });
        partnershipUpdated = pRes.recorded;
      }
    }

    return created({ recorded, partnershipUpdated, individual: summary });
  } catch (err) {
    return handleRouteError("streaks/POST", err);
  }
}
