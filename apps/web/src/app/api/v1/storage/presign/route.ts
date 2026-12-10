import { z } from "zod";
import {
  apiError,
  created,
  ensureDatabaseConfigured,
  handleRouteError,
  parseBody,
} from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  getPresignedAssetUrl,
  getSignedUploadTarget,
  isObjectStorageConfigured,
} from "@/lib/storage/assets";
import {
  authorizeAndBuildUploadKey,
  resolveUploadFileType,
} from "@/lib/storage/uploadPolicy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const presignUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  contentType: z.string().trim().max(180).optional().default(""),
  size: z.number().int().positive(),
  purpose: z.enum(["post", "reel", "resource", "chat"]),
  mentorshipId: z.string().uuid().nullable().optional().default(null),
});

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    if (!isObjectStorageConfigured()) {
      return apiError(
        "Neon Object Storage is not configured in environment. Add AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, and AWS_REGION.",
        503,
      );
    }

    const parsed = await parseBody(request, presignUploadSchema);
    if (parsed.error) return parsed.error;

    const { fileName, contentType, size, purpose, mentorshipId } = parsed.data;
    const resolved = resolveUploadFileType({ name: fileName, type: contentType });
    if (!resolved) {
      return apiError(
        "Unsupported file type. Allowed: JPEG, PNG, WebP, MP4, WebM, MOV, M4V, PDF, TXT, MD, or DOCX.",
        400,
      );
    }

    const authz = await authorizeAndBuildUploadKey({
      user,
      purpose,
      mentorshipId: mentorshipId ?? null,
      resolved,
      fileSize: size,
    });
    if (!authz.ok) {
      return apiError(authz.message, authz.status);
    }

    const target = await getSignedUploadTarget(authz.key, resolved.mime, 900);
    if (target.method !== "PUT") {
      return apiError("Direct presigned PUT uploads are unavailable.", 400);
    }

    const signedUrl = await getPresignedAssetUrl(authz.key, 3600);
    const permanentUrl = `/api/v1/storage/file?key=${encodeURIComponent(authz.key)}`;

    return created({
      key: authz.key,
      url: permanentUrl,
      signedUrl,
      uploadUrl: target.url,
      uploadHeaders: target.headers ?? { "Content-Type": resolved.mime },
      contentType: resolved.mime,
      size,
      fileName,
      category: resolved.category,
    });
  } catch (err) {
    return handleRouteError("storage/presign", err);
  }
}
