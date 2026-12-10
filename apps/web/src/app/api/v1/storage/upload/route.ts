import { eq } from "drizzle-orm";
import { getDb, users, verificationRecords } from "@interlink/database";
import { apiError, created, ensureDatabaseConfigured, handleRouteError } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/session";
import {
  getPresignedAssetUrl,
  isObjectStorageConfigured,
  uploadAsset,
} from "@/lib/storage/assets";
import {
  authorizeAndBuildUploadKey,
  MAX_INLINE_AVATAR_BYTES,
  resolveUploadFileType,
} from "@/lib/storage/uploadPolicy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const dbGuard = ensureDatabaseConfigured();
    if (dbGuard) return dbGuard;

    const user = await getCurrentUser();
    if (!user) return apiError("Authentication required.", 401);

    const formData = await request.formData().catch(() => null);
    if (!formData) return apiError("Expected multipart/form-data request.", 400);

    const file = formData.get("file");
    const purpose = String(formData.get("purpose") ?? "avatar");
    const mentorshipId = formData.get("mentorshipId")
      ? String(formData.get("mentorshipId"))
      : null;

    if (!(file instanceof File)) {
      return apiError("A file field is required.", 400);
    }

    const resolved = resolveUploadFileType({ name: file.name, type: file.type });
    if (!resolved) {
      return apiError(
        "Unsupported file type. Allowed: JPEG, PNG, WebP, MP4, WebM, MOV, M4V, PDF, TXT, MD, or DOCX.",
        400,
      );
    }

    if (purpose !== "avatar" && !isObjectStorageConfigured()) {
      return apiError(
        "Neon Object Storage is not configured in environment. Add AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, and AWS_REGION.",
        503,
      );
    }

    const authz = await authorizeAndBuildUploadKey({
      user,
      purpose,
      mentorshipId,
      resolved,
      fileSize: file.size,
    });
    if (!authz.ok) {
      return apiError(authz.message, authz.status);
    }

    const key = authz.key;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const db = getDb();

    if (purpose === "avatar") {
      let storedValue: string | null = null;
      let signedUrl: string | null = null;

      if (isObjectStorageConfigured()) {
        try {
          await uploadAsset(key, bytes, resolved.mime);
          storedValue = key;
          signedUrl = await getPresignedAssetUrl(key, 3600);
        } catch (storageErr) {
          console.error(
            "[storage/upload] Neon Object Storage upload failed, checking inline fallback:",
            storageErr instanceof Error ? storageErr.message : storageErr,
          );
        }
      }

      if (!storedValue) {
        if (bytes.byteLength > MAX_INLINE_AVATAR_BYTES) {
          return apiError(
            "Image exceeds 1 MB inline limit and object storage is unavailable. Please upload a smaller image.",
            400,
          );
        }
        const dataUrl = `data:${resolved.mime};base64,${Buffer.from(bytes).toString("base64")}`;
        storedValue = dataUrl;
        signedUrl = dataUrl;
      }

      await db
        .update(users)
        .set({ profileImage: storedValue, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      return created({
        key: storedValue,
        url: signedUrl,
        signedUrl,
        contentType: resolved.mime,
        size: file.size,
        fileName: file.name,
        category: resolved.category,
      });
    }

    await uploadAsset(key, bytes, resolved.mime);

    if (purpose === "verification") {
      await db.insert(verificationRecords).values({
        mentorId: user.id,
        verificationType: "uploaded_credential",
        documentReference: key,
        supportingSummary: `Uploaded ${file.name}`,
        status: "registered",
      });
    }

    const signedUrl = await getPresignedAssetUrl(key, 3600);
    const permanentUrl = `/api/v1/storage/file?key=${encodeURIComponent(key)}`;

    return created({
      key,
      url: permanentUrl,
      signedUrl,
      contentType: resolved.mime,
      size: file.size,
      fileName: file.name,
      category: resolved.category,
    });
  } catch (err) {
    return handleRouteError("storage/upload", err);
  }
}
