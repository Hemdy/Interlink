import type { AdminModerationContentItem } from "@/lib/admin-data";

export const MODERATION_REASON_PRESETS = [
  "Inappropriate or offensive media/language",
  "Spam or unsolicited commercial promotion",
  "Harassment or disrespectful conduct",
  "Misleading career, legal, or financial claims",
  "Copyright or community guidelines violation",
];

export function resolveAdminMediaUrl(
  url: string | null | undefined,
  webAppUrl: string,
): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  const cleanBase = webAppUrl.replace(/\/+$/, "");
  const cleanPath = url.startsWith("/") ? url : `/${url}`;
  return `${cleanBase}${cleanPath}`;
}

export function formatModerationActionLabel(action: string): string {
  switch (action) {
    case "admin_user_suspended":
      return "Account Suspended";
    case "admin_user_reactivated":
      return "Account Reactivated";
    case "admin_user_deactivated":
      return "Account Deactivated";
    case "admin_content_removed":
      return "Content Removed";
    case "admin_user_updated":
      return "Account Updated";
    case "admin_verification_updated":
      return "Mentor Verification";
    case "admin_report_resolved":
      return "Report Moderated";
    default:
      return action.replaceAll("_", " ");
  }
}

export function isContentVideo(item: AdminModerationContentItem): boolean {
  return item.mediaType === "video" || item.contentType === "reel";
}
