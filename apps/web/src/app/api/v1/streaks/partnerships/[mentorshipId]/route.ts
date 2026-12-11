import { eq } from "drizzle-orm";
import { getDb, mentorships } from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getSinglePartnershipStreakForParticipant } from "@/features/streaks/infrastructure/streakService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ mentorshipId: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { mentorshipId } = await context.params;
    if (!uuidSchema.safeParse(mentorshipId).success) {
      return apiError("Invalid mentorship ID.", 400);
    }

    const db = getDb();
    const [mentorship] = await db
      .select({
        id: mentorships.id,
        mentorId: mentorships.mentorId,
        menteeId: mentorships.menteeId,
      })
      .from(mentorships)
      .where(eq(mentorships.id, mentorshipId))
      .limit(1);

    if (!mentorship) {
      return apiError("Mentorship not found.", 404);
    }

    if (mentorship.mentorId !== user.id && mentorship.menteeId !== user.id) {
      return apiError("Forbidden.", 403);
    }

    const partnership = await getSinglePartnershipStreakForParticipant(
      mentorshipId,
      user.id,
    );
    if (!partnership) {
      return apiError("Partnership streak not found.", 404);
    }

    const response = ok({ partnership });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (err) {
    return handleRouteError("streaks/partnerships/[mentorshipId]/GET", err);
  }
}
