"use client";

import React, { useEffect, useState } from "react";
import { formatDateTime } from "@interlink/utils";
import {
  Activity,
  Briefcase,
  CheckCircle2,
  Eye,
  FileText,
  Film,
  GraduationCap,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import type { AdminModerationContentItem, AdminModerationLogItem } from "@/lib/admin-data";
import type { PendingModerationAction } from "./ModerationActionModal";
import { formatModerationActionLabel, isContentVideo, resolveAdminMediaUrl } from "./moderationHelpers";

export interface AdminUserDetailPayload {
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    username: string | null;
    profileImage: string | null;
    status: string;
    roles: string[];
    emailVerifiedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  subscription: {
    planSlug: string;
    status: string;
    billingInterval: string;
    provider: string;
    currency: string;
    currentPeriodEnd: string | null;
  } | null;
  mentorProfile: {
    currentPosition: string;
    organisation: string | null;
    yearsOfExperience: number;
    biography: string;
    expertiseAreas: string[];
    skills: string[];
    pricingMode: string;
    availabilityStatus: string;
    verificationStatus: string;
    isFeaturedMentor: boolean;
    location: string | null;
    linkedinUrl: string | null;
    portfolioUrl: string | null;
    onboardingCompleted: boolean;
  } | null;
  menteeProfile: {
    currentOccupation: string;
    education: string | null;
    careerAspirations: string;
    careerInterests: string[];
    existingSkills: string[];
    skillsToDevelop: string[];
    location: string | null;
    onboardingCompleted: boolean;
  } | null;
  activity: {
    mentorshipsAsMentorCount: number;
    mentorshipsAsMenteeCount: number;
    activeMentorshipsCount: number;
    postsCount: number;
    videosCount: number;
    resourcesCount: number;
    totalLikesReceived: number;
    totalCommentsReceived: number;
    openReportsCount: number;
  };
  publishedContent: AdminModerationContentItem[];
  reportsAgainstUser: Array<{
    id: string;
    reason: string;
    description: string;
    status: string;
    resolution: string | null;
    createdAt: string;
  }>;
  moderationHistory: AdminModerationLogItem[];
}

export function UserProfileModal({
  userId,
  refreshToken,
  webAppUrl,
  onClose,
  onReviewContent,
  onTriggerAction,
  onToggleFeatured,
}: {
  userId: string | null;
  refreshToken: number;
  webAppUrl: string;
  onClose: () => void;
  onReviewContent: (item: AdminModerationContentItem) => void;
  onTriggerAction: (action: PendingModerationAction) => void;
  onToggleFeatured: (userId: string, nextFeatured: boolean) => Promise<void>;
}) {
  const [detail, setDetail] = useState<AdminUserDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<"posts" | "profile" | "history">("posts");

  useEffect(() => {
    if (!userId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void fetch(`/api/admin/users/${userId}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error || "Unable to load user profile.");
        }
        return (await res.json()) as AdminUserDetailPayload;
      })
      .then((payload) => {
        if (!cancelled) setDetail(payload);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to load user profile.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, refreshToken]);

  if (!userId) return null;

  const fullName = detail
    ? `${detail.user.firstName} ${detail.user.lastName}`.trim()
    : "Member Profile";
  const avatarSrc = resolveAdminMediaUrl(detail?.user.profileImage, webAppUrl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="User profile and moderation view"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-5"
    >
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-interlink-border bg-interlink-surface shadow-modal">
        {/* Top Profile Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-interlink-border px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={fullName}
                className="h-12 w-12 shrink-0 rounded-full border border-interlink-border object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-interlink-forest text-sm font-bold text-white">
                {detail ? `${detail.user.firstName[0] ?? ""}${detail.user.lastName[0] ?? ""}` : "U"}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-base font-semibold text-interlink-ink">
                  {fullName}
                </h2>
                {detail && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                      detail.user.status === "active"
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                        : "bg-rose-500/15 text-rose-500"
                    }`}
                  >
                    {detail.user.status}
                  </span>
                )}
                {detail?.user.roles.map((r) => (
                  <span
                    key={r}
                    className="rounded-full bg-interlink-forest/12 px-2 py-0.5 text-[10px] font-semibold capitalize text-interlink-forest"
                  >
                    {r.replace("_", " ")}
                  </span>
                ))}
              </div>
              {detail && (
                <p className="truncate text-xs text-interlink-muted">
                  {detail.user.email}
                  {detail.user.username ? ` · @${detail.user.username}` : ""} · Joined{" "}
                  {formatDateTime(detail.user.createdAt)}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {detail?.mentorProfile && (
              <button
                type="button"
                onClick={() =>
                  void onToggleFeatured(
                    detail.user.id,
                    !detail.mentorProfile!.isFeaturedMentor,
                  )
                }
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  detail.mentorProfile.isFeaturedMentor
                    ? "bg-amber-500/20 text-amber-600 dark:text-amber-300"
                    : "border border-interlink-border text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                {detail.mentorProfile.isFeaturedMentor ? "Featured Mentor ★" : "Feature Mentor"}
              </button>
            )}

            {detail && detail.user.status === "active" && (
              <button
                type="button"
                onClick={() =>
                  onTriggerAction({
                    kind: "suspend_user",
                    userId: detail.user.id,
                    userName: fullName,
                    userEmail: detail.user.email,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                Suspend Account
              </button>
            )}

            {detail && detail.user.status !== "active" && (
              <button
                type="button"
                onClick={() =>
                  onTriggerAction({
                    kind: "reactivate_user",
                    userId: detail.user.id,
                    userName: fullName,
                    userEmail: detail.user.email,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full bg-interlink-forest px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Reactivate Account
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close user profile modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-interlink-border text-interlink-muted hover:text-interlink-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loading && (
          <div className="p-10 text-center text-xs text-interlink-muted">
            Loading complete account profile, activity, and published posts...
          </div>
        )}

        {loadError && !loading && (
          <div className="m-5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs font-medium text-rose-500">
            {loadError}
          </div>
        )}

        {detail && !loading && (
          <>
            {/* Activity Quick Strip + Section Tabs */}
            <div className="border-b border-interlink-border bg-interlink-app-bg/50 px-5 pt-3">
              <div className="grid grid-cols-2 gap-2.5 pb-3 sm:grid-cols-5">
                {[
                  { label: "Published Posts", val: detail.publishedContent.length },
                  { label: "Videos / Reels", val: detail.activity.videosCount },
                  { label: "Written Resources", val: detail.activity.resourcesCount },
                  { label: "Active Mentorships", val: detail.activity.activeMentorshipsCount },
                  { label: "Open Reports", val: detail.activity.openReportsCount },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-interlink-border bg-interlink-surface px-3 py-2"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-interlink-muted">
                      {stat.label}
                    </p>
                    <p className="mt-0.5 font-display text-base font-bold text-interlink-ink">
                      {stat.val}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                {(
                  [
                    {
                      id: "posts",
                      label: `Published Posts & Videos (${detail.publishedContent.length})`,
                    },
                    { id: "profile", label: "Account & Bio Details" },
                    {
                      id: "history",
                      label: `Activity & Moderation Log (${detail.moderationHistory.length})`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSection(t.id)}
                    className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                      section === t.id
                        ? "border-interlink-forest text-interlink-forest"
                        : "border-transparent text-interlink-muted hover:text-interlink-ink"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* SECTION 1: PUBLISHED POSTS & VIDEOS */}
              {section === "posts" && (
                <div className="space-y-3">
                  {detail.publishedContent.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-interlink-border p-8 text-center text-xs text-interlink-muted">
                      This member has not published any community posts, videos, or resources yet.
                    </div>
                  ) : (
                    detail.publishedContent.map((item) => {
                      const videoFlag = isContentVideo(item);
                      return (
                        <div
                          key={`${item.contentType}-${item.id}`}
                          className="flex flex-col justify-between gap-3 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-4 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded-full bg-interlink-forest/15 px-2.5 py-0.5 text-[11px] font-semibold text-interlink-forest">
                                {videoFlag ? (
                                  <Film className="h-3 w-3" />
                                ) : (
                                  <FileText className="h-3 w-3" />
                                )}
                                {item.kindLabel}
                              </span>
                              <span className="text-[11px] font-medium text-interlink-muted">
                                {item.topic}
                              </span>
                              <span className="text-[11px] text-interlink-muted">
                                · {formatDateTime(item.createdAt)}
                              </span>
                            </div>
                            <p className="truncate text-sm font-semibold text-interlink-ink">
                              {item.title || "Untitled Post"}
                            </p>
                            <p className="line-clamp-2 text-xs text-interlink-muted">
                              {item.body}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onReviewContent(item)}
                              className="inline-flex items-center gap-1 rounded-full border border-interlink-border bg-interlink-surface px-3 py-1.5 text-xs font-semibold text-interlink-ink hover:border-interlink-forest"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Review
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onTriggerAction({
                                  kind: "remove_content",
                                  contentId: item.id,
                                  contentType: item.contentType,
                                  title: item.title || item.kindLabel,
                                  authorName: fullName,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/25"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* SECTION 2: COMPLETE ACCOUNT & ROLE DETAILS */}
              {section === "profile" && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-4 text-xs">
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-interlink-ink">
                      <CheckCircle2 className="h-4 w-4 text-interlink-forest" /> Account Overview
                    </h3>
                    <p>
                      <span className="text-interlink-muted">Email:</span>{" "}
                      <strong>{detail.user.email}</strong>
                    </p>
                    <p>
                      <span className="text-interlink-muted">Email Verified:</span>{" "}
                      <strong>
                        {detail.user.emailVerifiedAt
                          ? formatDateTime(detail.user.emailVerifiedAt)
                          : "Unverified"}
                      </strong>
                    </p>
                    <p>
                      <span className="text-interlink-muted">Subscription Plan:</span>{" "}
                      <strong className="uppercase">
                        {detail.subscription?.planSlug ?? "free"} (
                        {detail.subscription?.status ?? "active"})
                      </strong>
                    </p>
                    <p>
                      <span className="text-interlink-muted">Total Engagement:</span>{" "}
                      <strong>
                        {detail.activity.totalLikesReceived} likes ·{" "}
                        {detail.activity.totalCommentsReceived} comments
                      </strong>
                    </p>
                  </div>

                  {detail.mentorProfile && (
                    <div className="space-y-2 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-4 text-xs">
                      <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-interlink-ink">
                        <Briefcase className="h-4 w-4 text-interlink-forest" /> Mentor Profile
                      </h3>
                      <p>
                        <span className="text-interlink-muted">Role:</span>{" "}
                        <strong>
                          {detail.mentorProfile.currentPosition || "Not set"}
                          {detail.mentorProfile.organisation
                            ? ` at ${detail.mentorProfile.organisation}`
                            : ""}
                        </strong>
                      </p>
                      <p>
                        <span className="text-interlink-muted">Verification:</span>{" "}
                        <strong className="capitalize">
                          {detail.mentorProfile.verificationStatus}
                        </strong>{" "}
                        · Pricing: {detail.mentorProfile.pricingMode}
                      </p>
                      <p>
                        <span className="text-interlink-muted">Mentorships as Mentor:</span>{" "}
                        <strong>{detail.activity.mentorshipsAsMentorCount}</strong>
                      </p>
                      {detail.mentorProfile.biography && (
                        <p className="text-interlink-muted line-clamp-3">
                          {detail.mentorProfile.biography}
                        </p>
                      )}
                    </div>
                  )}

                  {detail.menteeProfile && (
                    <div className="space-y-2 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-4 text-xs">
                      <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-interlink-ink">
                        <GraduationCap className="h-4 w-4 text-interlink-forest" /> Mentee Profile
                      </h3>
                      <p>
                        <span className="text-interlink-muted">Occupation:</span>{" "}
                        <strong>{detail.menteeProfile.currentOccupation || "Not set"}</strong>
                      </p>
                      {detail.menteeProfile.education && (
                        <p>
                          <span className="text-interlink-muted">Education:</span>{" "}
                          <strong>{detail.menteeProfile.education}</strong>
                        </p>
                      )}
                      <p>
                        <span className="text-interlink-muted">Mentorships as Mentee:</span>{" "}
                        <strong>{detail.activity.mentorshipsAsMenteeCount}</strong>
                      </p>
                      {detail.menteeProfile.careerAspirations && (
                        <p className="text-interlink-muted line-clamp-3">
                          {detail.menteeProfile.careerAspirations}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 3: ACTIVITY & MODERATION LOG */}
              {section === "history" && (
                <div className="space-y-4">
                  {detail.reportsAgainstUser.length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-rose-500/25 bg-rose-500/5 p-4">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-rose-500">
                        <ShieldAlert className="h-4 w-4" /> Safety Reports Filed Against User (
                        {detail.reportsAgainstUser.length})
                      </h3>
                      {detail.reportsAgainstUser.map((rep) => (
                        <div
                          key={rep.id}
                          className="rounded-xl border border-interlink-border bg-interlink-surface p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold capitalize">
                              {rep.reason.replaceAll("_", " ")}
                            </span>
                            <span className="text-[11px] uppercase text-interlink-muted">
                              {rep.status}
                            </span>
                          </div>
                          <p className="mt-1 text-interlink-muted">{rep.description}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-interlink-ink">
                      <Activity className="h-4 w-4 text-interlink-forest" /> Moderation &amp; Audit History
                    </h3>
                    {detail.moderationHistory.length === 0 ? (
                      <p className="rounded-2xl border border-dashed border-interlink-border p-6 text-center text-xs text-interlink-muted">
                        No moderation actions logged for this account yet.
                      </p>
                    ) : (
                      detail.moderationHistory.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-3.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-interlink-ink">
                              {formatModerationActionLabel(log.action)}
                            </span>
                            <span className="text-[11px] text-interlink-muted">
                              {formatDateTime(log.createdAt)} · By {log.actorName}
                            </span>
                          </div>
                          {log.reason && (
                            <p className="mt-1 text-interlink-muted">
                              <strong>Reason:</strong> {log.reason}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
