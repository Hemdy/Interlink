import "server-only";

import { randomUUID } from "node:crypto";
import { uuidSchema } from "@interlink/validation";
import type { SessionUser } from "@interlink/types";
import { isAdminRole } from "@/lib/auth/session";
import { getMentorshipForParticipant } from "@/features/mentorships/infrastructure/mentorshipQueries";

export const MAX_IMAGE_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_INLINE_AVATAR_BYTES = 1024 * 1024;

export type AssetCategory = "image" | "video" | "document";

export interface ResolvedAssetType {
  ext: string;
  mime: string;
  category: AssetCategory;
}

const MIME_TO_EXT: Record<string, ResolvedAssetType> = {
  "image/jpeg": { ext: "jpg", mime: "image/jpeg", category: "image" },
  "image/jpg": { ext: "jpg", mime: "image/jpeg", category: "image" },
  "image/png": { ext: "png", mime: "image/png", category: "image" },
  "image/webp": { ext: "webp", mime: "image/webp", category: "image" },
  "video/mp4": { ext: "mp4", mime: "video/mp4", category: "video" },
  "video/webm": { ext: "webm", mime: "video/webm", category: "video" },
  "video/quicktime": { ext: "mov", mime: "video/quicktime", category: "video" },
  "video/x-m4v": { ext: "m4v", mime: "video/mp4", category: "video" },
  "application/pdf": { ext: "pdf", mime: "application/pdf", category: "document" },
  "text/plain": { ext: "txt", mime: "text/plain", category: "document" },
  "text/markdown": { ext: "md", mime: "text/markdown", category: "document" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    ext: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    category: "document",
  },
};

const EXT_TO_MIME: Record<string, ResolvedAssetType> = {
  jpg: { ext: "jpg", mime: "image/jpeg", category: "image" },
  jpeg: { ext: "jpg", mime: "image/jpeg", category: "image" },
  png: { ext: "png", mime: "image/png", category: "image" },
  webp: { ext: "webp", mime: "image/webp", category: "image" },
  mp4: { ext: "mp4", mime: "video/mp4", category: "video" },
  webm: { ext: "webm", mime: "video/webm", category: "video" },
  mov: { ext: "mov", mime: "video/quicktime", category: "video" },
  m4v: { ext: "m4v", mime: "video/mp4", category: "video" },
  pdf: { ext: "pdf", mime: "application/pdf", category: "document" },
  txt: { ext: "txt", mime: "text/plain", category: "document" },
  md: { ext: "md", mime: "text/markdown", category: "document" },
  docx: {
    ext: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    category: "document",
  },
};

export function resolveUploadFileType(input: {
  name: string;
  type?: string | null;
}): ResolvedAssetType | null {
  const normalizedType = (input.type ?? "").toLowerCase().trim();
  if (normalizedType && MIME_TO_EXT[normalizedType]) {
    return MIME_TO_EXT[normalizedType];
  }
  const fileExt = input.name.split(".").pop()?.toLowerCase().trim();
  if (fileExt && EXT_TO_MIME[fileExt]) {
    return EXT_TO_MIME[fileExt];
  }
  return null;
}

export async function authorizeAndBuildUploadKey(params: {
  user: SessionUser;
  purpose: string;
  mentorshipId: string | null;
  resolved: ResolvedAssetType;
  fileSize: number;
}): Promise<
  | { ok: true; key: string }
  | { ok: false; message: string; status: number }
> {
  const { user, purpose, mentorshipId, resolved, fileSize } = params;

  const maxAllowedBytes =
    purpose === "avatar"
      ? MAX_AVATAR_BYTES
      : resolved.category === "video"
        ? MAX_VIDEO_BYTES
        : MAX_IMAGE_DOC_BYTES;

  if (fileSize <= 0 || fileSize > maxAllowedBytes) {
    return {
      ok: false,
      status: 400,
      message: `File size must be between 1 byte and ${Math.round(maxAllowedBytes / (1024 * 1024))} MB.`,
    };
  }

  if (purpose === "avatar" && resolved.category !== "image") {
    return {
      ok: false,
      status: 400,
      message: "Profile photographs must be JPEG, PNG, or WebP images.",
    };
  }

  if (purpose === "verification" && resolved.category === "video") {
    return {
      ok: false,
      status: 400,
      message: "Verification uploads must be PDF documents or images.",
    };
  }

  if (purpose === "avatar") {
    return { ok: true, key: `avatars/${user.id}/${randomUUID()}.${resolved.ext}` };
  }

  if (purpose === "verification") {
    return { ok: true, key: `verifications/${user.id}/${randomUUID()}.${resolved.ext}` };
  }

  if (purpose === "reel") {
    if (!user.roles.includes("mentor") && !isAdminRole(user.roles)) {
      return {
        ok: false,
        status: 403,
        message: "Only mentors or administrators can upload spotlight media.",
      };
    }
    if (resolved.category === "document") {
      return {
        ok: false,
        status: 400,
        message: "Spotlight reels require video or image files.",
      };
    }
    return { ok: true, key: `reels/${user.id}/${randomUUID()}.${resolved.ext}` };
  }

  if (purpose === "chat") {
    if (!mentorshipId || !uuidSchema.safeParse(mentorshipId).success) {
      return {
        ok: false,
        status: 400,
        message: "Valid mentorshipId is required for chat uploads.",
      };
    }
    const mentorship = await getMentorshipForParticipant(mentorshipId, user.id);
    if (!mentorship) {
      return { ok: false, status: 403, message: "Forbidden." };
    }
    return { ok: true, key: `chat/${mentorshipId}/${randomUUID()}.${resolved.ext}` };
  }

  if (purpose === "resource") {
    if (mentorshipId) {
      if (!uuidSchema.safeParse(mentorshipId).success) {
        return {
          ok: false,
          status: 400,
          message: "Invalid mentorshipId for resource upload.",
        };
      }
      const mentorship = await getMentorshipForParticipant(mentorshipId, user.id);
      if (!mentorship) {
        return { ok: false, status: 403, message: "Forbidden." };
      }
      return { ok: true, key: `resources/${mentorshipId}/${randomUUID()}.${resolved.ext}` };
    }
    return { ok: true, key: `resources/${user.id}/${randomUUID()}.${resolved.ext}` };
  }

  if (purpose === "post") {
    return { ok: true, key: `posts/${user.id}/${randomUUID()}.${resolved.ext}` };
  }

  return { ok: false, status: 400, message: "Invalid upload purpose." };
}
