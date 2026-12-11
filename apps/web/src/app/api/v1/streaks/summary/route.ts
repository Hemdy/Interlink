import { apiError, ensureDatabaseConfigured, handleRouteError, ok } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import { getStreakDashboardSummary } from "@/features/streaks/infrastructure/streakService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const summary = await getStreakDashboardSummary(user.id);
    const response = ok(summary);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (err) {
    return handleRouteError("streaks/summary/GET", err);
  }
}
