import { NextResponse } from "next/server";
import { apiError, handleRouteError } from "@/lib/api/http";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { getMentorshipForParticipant } from "@/features/mentorships/infrastructure/mentorshipQueries";
import {
  assetExists,
  getPresignedAssetUrl,
  isObjectStorageConfigured,
} from "@/lib/storage/assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    if (!isObjectStorageConfigured()) {
      return apiError(
        "Neon Object Storage is not configured in environment. Add AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, and AWS_REGION.",
        503,
      );
    }

    const { searchParams } = new URL(request.url);
    const key = searchParams.get("key") ?? "";
    const mode = searchParams.get("mode");

    if (!key || key.includes("..")) {
      return apiError("Invalid asset key.", 400);
    }

    const parts = key.split("/");
    const folder = parts[0];
    const scopeId = parts[1];

    const isPublicFolder =
      folder === "avatars" || folder === "reels" || folder === "posts";

    if (!isPublicFolder) {
      const user = await getCurrentUser();
      if (!user) return apiError("Authentication required.", 401);

      if (folder === "verifications") {
        if (scopeId !== user.id && !isAdminRole(user.roles)) {
          return apiError("Forbidden.", 403);
        }
      } else if (folder === "resources") {
        if (!scopeId) return apiError("Invalid resource key.", 400);
        const mentorship = await getMentorshipForParticipant(scopeId, user.id);
        if (!mentorship && scopeId !== user.id && !isAdminRole(user.roles)) {
          return apiError("Forbidden.", 403);
        }
      } else if (folder === "chat") {
        if (!scopeId) return apiError("Invalid chat key.", 400);
        const mentorship = await getMentorshipForParticipant(scopeId, user.id);
        if (!mentorship && !isAdminRole(user.roles)) {
          return apiError("Forbidden.", 403);
        }
      } else {
        return apiError("Unsupported asset scope.", 400);
      }
    }

    if (mode === "json") {
      const exists = await assetExists(key);
      if (!exists) {
        return apiError("File not found in Neon Object Storage.", 404);
      }
      const signedUrl = await getPresignedAssetUrl(key, 3600);
      return NextResponse.json(
        { data: { key, url: signedUrl } },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    // Generate presigned URL directly without an extra HeadObject round-trip;
    // storage returns 404 directly if the object does not exist.
    const signedUrl = await getPresignedAssetUrl(key, 3600);
    const response = NextResponse.redirect(signedUrl, 307);
    // Keep redirect caching browser-private so shared CDNs never serve stale signed URLs
    response.headers.set(
      "Cache-Control",
      isPublicFolder ? "private, max-age=300" : "private, no-store",
    );
    return response;
  } catch (err) {
    return handleRouteError("storage/file", err);
  }
}
