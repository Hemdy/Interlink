import { updateStreakPreferencesSchema } from "@interlink/validation";
import {
  apiError,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  getOrCreateStreakSettings,
  updateUserStreakPreferences,
} from "@/features/streaks/infrastructure/streakService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const settings = await getOrCreateStreakSettings(user.id);
    const response = ok({ settings });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (err) {
    return handleRouteError("streaks/preferences/GET", err);
  }
}

export async function PUT(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const parsed = await parseBody(request, updateStreakPreferencesSchema);
    if (parsed.error) return parsed.error;

    const settings = await updateUserStreakPreferences(user.id, parsed.data);
    return ok({ settings });
  } catch (err) {
    return handleRouteError("streaks/preferences/PUT", err);
  }
}
