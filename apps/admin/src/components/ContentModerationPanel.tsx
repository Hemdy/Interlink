"use client";

import React, { useMemo, useState } from "react";
import { formatDateTime } from "@interlink/utils";
import { Activity, Eye, FileText, Film, Trash2, User } from "lucide-react";
import type { AdminModerationContentItem, AdminModerationLogItem } from "@/lib/admin-data";
import type { PendingModerationAction } from "./ModerationActionModal";
import { formatModerationActionLabel, isContentVideo } from "./moderationHelpers";

type OverviewData = Awaited<
  ReturnType<typeof import("@/lib/admin-data").loadAdminOverviewData>
>;

type ContentFilter = "all" | "video" | "resource" | "post";

export function ContentModerationPanel({
  publishedContent,
  moderationLogs,
  pendingVerifications,
  pendingReports,
  industriesCount,
  newCategory,
  onChangeNewCategory,
  onAddCategory,
  onUpdateVerification,
  onResolveReport,
  onReviewContent,
  onInspectAuthor,
  onTriggerAction,
}: {
  publishedContent: AdminModerationContentItem[];
  moderationLogs: AdminModerationLogItem[];
  pendingVerifications: OverviewData["pendingVerifications"];
  pendingReports: OverviewData["pendingReports"];
  industriesCount: number;
  newCategory: string;
  onChangeNewCategory: (v: string) => void;
  onAddCategory: (e: React.FormEvent) => Promise<void>;
  onUpdateVerification: (id: string, status: "verified" | "rejected") => Promise<void>;
  onResolveReport: (id: string, status: "resolved" | "dismissed") => Promise<void>;
  onReviewContent: (item: AdminModerationContentItem) => void;
  onInspectAuthor: (authorId: string) => void;
  onTriggerAction: (action: PendingModerationAction) => void;
}) {
  const [contentFilter, setContentFilter] = useState<ContentFilter>("all");
  const [contentSearch, setContentSearch] = useState("");

  const filteredContent = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    return publishedContent.filter((item) => {
      if (contentFilter === "video" && !isContentVideo(item)) return false;
      if (
        contentFilter === "resource" &&
        item.contentType !== "resource" &&
        item.mediaType !== "document" &&
        !item.kindLabel.toLowerCase().includes("resource")
      ) {
        return false;
      }
      if (contentFilter === "post" && isContentVideo(item)) return false;
      if (!q) return true;
      return (
        (item.title?.toLowerCase().includes(q) ?? false) ||
        item.body.toLowerCase().includes(q) ||
        item.authorName.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q)
      );
    });
  }, [publishedContent, contentFilter, contentSearch]);

  return (
    <div className="space-y-6">
      {/* Published Content Moderation Queue */}
      <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-interlink-ink">
              Published Videos, Resources &amp; Posts ({filteredContent.length})
            </h2>
            <p className="text-xs text-interlink-muted">
              Review video reels, uploaded documents, and community posts from mentors and mentees.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "all", label: "All Content" },
                { id: "video", label: "Videos" },
                { id: "resource", label: "Resources" },
                { id: "post", label: "Written Posts" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setContentFilter(btn.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  contentFilter === btn.id
                    ? "bg-interlink-forest text-white"
                    : "border border-interlink-border bg-interlink-app-bg text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                {btn.label}
              </button>
            ))}

            <input
              type="search"
              placeholder="Search title, author, topic..."
              value={contentSearch}
              onChange={(e) => setContentSearch(e.target.value)}
              className="w-full rounded-full border border-interlink-border bg-interlink-app-bg px-3.5 py-1.5 text-xs sm:w-56"
            />
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          {filteredContent.length === 0 ? (
            <p className="rounded-xl border border-dashed border-interlink-border p-6 text-center text-xs text-interlink-muted">
              No published posts match the active moderation filter.
            </p>
          ) : (
            filteredContent.slice(0, 40).map((item) => {
              const videoFlag = isContentVideo(item);
              return (
                <div
                  key={`${item.contentType}-${item.id}`}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-interlink-border bg-interlink-app-bg/50 p-3.5 text-xs sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-interlink-forest/15 px-2.5 py-0.5 text-[10px] font-semibold text-interlink-forest">
                        {videoFlag ? <Film className="h-3 w-3" /> : <FileText className="h-3 w-3" />}
                        {item.kindLabel}
                      </span>
                      <span className="font-semibold text-interlink-ink">{item.authorName}</span>
                      <span className="text-[11px] text-interlink-muted">
                        · {item.topic} · {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="truncate text-sm font-semibold text-interlink-ink">
                      {item.title || "Untitled Publication"}
                    </p>
                    <p className="line-clamp-1 text-interlink-muted">{item.body}</p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {item.authorId && (
                      <button
                        type="button"
                        onClick={() => onInspectAuthor(item.authorId)}
                        className="inline-flex items-center gap-1 rounded-full border border-interlink-border bg-interlink-surface px-3 py-1.5 text-[11px] font-semibold text-interlink-ink hover:border-interlink-forest"
                      >
                        <User className="h-3 w-3" /> Author
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onReviewContent(item)}
                      className="inline-flex items-center gap-1 rounded-full border border-interlink-border bg-interlink-surface px-3 py-1.5 text-[11px] font-semibold text-interlink-ink hover:border-interlink-forest"
                    >
                      <Eye className="h-3 w-3" /> Review Content
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerAction({
                          kind: "remove_content",
                          contentId: item.id,
                          contentType: item.contentType,
                          title: item.title || item.kindLabel,
                          authorName: item.authorName,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1.5 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3 w-3" /> Remove
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Existing Verifications + Open Reports + Categories Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
          <h2 className="font-display text-base font-semibold">
            Pending Mentor Verifications ({pendingVerifications.length})
          </h2>
          <div className="mt-4 space-y-3">
            {pendingVerifications.length === 0 ? (
              <p className="text-xs text-interlink-muted">No pending mentor reviews.</p>
            ) : (
              pendingVerifications.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-interlink-border bg-interlink-app-bg p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-interlink-ink">
                      {v.firstName} {v.lastName}
                    </p>
                    <p className="text-interlink-muted">
                      {v.currentPosition} · {v.yearsOfExperience} yrs exp
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void onUpdateVerification(v.id, "verified")}
                      className="rounded-full bg-interlink-forest px-3 py-1 font-semibold text-white"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => void onUpdateVerification(v.id, "rejected")}
                      className="rounded-full border border-rose-500/30 px-3 py-1 font-semibold text-rose-500"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
            <h2 className="font-display text-base font-semibold">
              Open Safety Reports ({pendingReports.length})
            </h2>
            <div className="mt-4 space-y-3">
              {pendingReports.length === 0 ? (
                <p className="text-xs text-interlink-muted">No open reports.</p>
              ) : (
                pendingReports.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-interlink-border bg-interlink-app-bg p-3 text-xs"
                  >
                    <p className="font-semibold capitalize text-interlink-ink">
                      {r.reason.replace("_", " ")}
                    </p>
                    <p className="mt-1 text-interlink-muted">{r.description}</p>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void onResolveReport(r.id, "resolved")}
                        className="rounded-full bg-interlink-forest px-3 py-1 font-semibold text-white"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => void onResolveReport(r.id, "dismissed")}
                        className="rounded-full border border-interlink-border px-3 py-1 font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
            <h2 className="font-display text-base font-semibold">
              Industry Categories ({industriesCount})
            </h2>
            <form onSubmit={onAddCategory} className="mt-3 flex gap-2">
              <input
                type="text"
                required
                placeholder="New industry (e.g., CleanTech)"
                value={newCategory}
                onChange={(e) => onChangeNewCategory(e.target.value)}
                className="flex-1 rounded-xl border border-interlink-border bg-interlink-app-bg px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-full bg-interlink-forest px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Moderation Audit History */}
      <div className="overflow-x-auto rounded-2xl border border-interlink-border bg-interlink-surface p-5 shadow-subtle">
        <h2 className="mb-3 flex items-center gap-2 font-display text-base font-semibold text-interlink-ink">
          <Activity className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
          Moderation Actions &amp; Reasons Log ({moderationLogs.length})
        </h2>
        {moderationLogs.length === 0 ? (
          <p className="text-xs text-interlink-muted">No moderation actions recorded yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-interlink-border text-interlink-muted">
                <th className="py-2 pr-4 font-semibold">Timestamp</th>
                <th className="py-2 pr-4 font-semibold">Moderator</th>
                <th className="py-2 pr-4 font-semibold">Action</th>
                <th className="py-2 pr-4 font-semibold">Target</th>
                <th className="py-2 font-semibold">Recorded Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-interlink-border/60">
              {moderationLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 pr-4 whitespace-nowrap text-interlink-muted">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="py-2.5 pr-4 font-semibold text-interlink-ink">
                    {log.actorName}
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="rounded-full bg-interlink-app-bg px-2.5 py-0.5 text-[11px] font-semibold text-interlink-ink">
                      {formatModerationActionLabel(log.action)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-interlink-ink">
                    {log.targetLabel || `${log.entityType}`}
                  </td>
                  <td className="py-2.5 text-interlink-muted">
                    {log.reason || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
