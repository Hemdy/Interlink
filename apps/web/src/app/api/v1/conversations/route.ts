import { openConversationSchema } from "@interlink/validation";
import { apiError, ensureDatabaseConfigured, handleRouteError, ok, parseBody } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  countUserUnreadMessages,
  findOrCreateDirectConversation,
  listCanonicalUserThreads,
} from "@/features/messaging/infrastructure/conversationQueries";

export async function GET(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const url = new URL(request.url);
    if (url.searchParams.get("summary") === "1") {
      const totalUnreadMessages = await countUserUnreadMessages(user.id);
      return ok({ totalUnreadMessages });
    }

    const { threads, totalUnreadMessages } = await listCanonicalUserThreads(user.id);

    return ok({
      conversations: threads.map((t) => ({
        id: t.conversationId,
        mentorshipId: t.mentorshipId,
        mentorshipStatus: t.mentorshipStatus,
        partner: t.partner,
        lastMessage: t.lastMessage,
        unreadCount: t.unreadCount,
        updatedAt: t.updatedAt,
      })),
      totalUnreadMessages,
    });
  } catch (error) {
    return handleRouteError("conversations/GET", error);
  }
}

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const parsed = await parseBody(request, openConversationSchema);
    if (parsed.error) return parsed.error;

    const resolved = await findOrCreateDirectConversation(user.id, parsed.data);
    if (!resolved) {
      return apiError("Mentorship conversation not found or unauthorized.", 404);
    }

    return ok(resolved);
  } catch (error) {
    return handleRouteError("conversations/POST", error);
  }
}
