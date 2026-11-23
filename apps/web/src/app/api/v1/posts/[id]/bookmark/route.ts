import { and, eq } from "drizzle-orm";
import { communityPosts, getDb, postBookmarks } from "@interlink/database";
import { uuidSchema } from "@interlink/validation";
import {
  apiError,
  ensureDatabaseConfigured,
  handleRouteError,
  ok,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const { id: postId } = await context.params;
    if (!uuidSchema.safeParse(postId).success) {
      return apiError("Invalid post ID.", 400);
    }

    const db = getDb();
    const [post] = await db
      .select({ id: communityPosts.id })
      .from(communityPosts)
      .where(eq(communityPosts.id, postId))
      .limit(1);

    if (!post) {
      return apiError("Post not found.", 404);
    }

    const [existing] = await db
      .select({ id: postBookmarks.id })
      .from(postBookmarks)
      .where(and(eq(postBookmarks.postId, postId), eq(postBookmarks.userId, user.id)))
      .limit(1);

    if (existing) {
      await db.delete(postBookmarks).where(eq(postBookmarks.id, existing.id));
      return ok({ bookmarked: false });
    }

    await db
      .insert(postBookmarks)
      .values({ postId, userId: user.id })
      .onConflictDoNothing({ target: [postBookmarks.postId, postBookmarks.userId] });

    return ok({ bookmarked: true });
  } catch (error) {
    return handleRouteError("posts/[id]/bookmark/POST", error);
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

    const { id: postId } = await context.params;
    if (!uuidSchema.safeParse(postId).success) {
      return apiError("Invalid post ID.", 400);
    }

    await getDb()
      .delete(postBookmarks)
      .where(and(eq(postBookmarks.postId, postId), eq(postBookmarks.userId, user.id)));

    return ok({ bookmarked: false });
  } catch (error) {
    return handleRouteError("posts/[id]/bookmark/DELETE", error);
  }
}
