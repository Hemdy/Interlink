"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  Flame,
  Heart,
  Mail,
  MailOpen,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/ui/Feedback";
import { useToast } from "@/components/ui/ToastProvider";
import { setOptimisticUnreadNotifications } from "@/features/pwa/useNavigationMode";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  actionUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

function getDateBucket(iso: string): "Today" | "Yesterday" | "Others" {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Others";

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);

  if (date >= startOfToday) return "Today";
  if (date >= startOfYesterday) return "Yesterday";
  return "Others";
}

function formatCompactTimestamp(iso: string, bucket: "Today" | "Yesterday" | "Others"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (bucket === "Others") {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  }
  return date
    .toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "UTC",
    })
    .replace(/\s+/g, "")
    .toLowerCase();
}

function getNotificationVisual(type: string): {
  icon: React.ComponentType<{ className?: string }>;
  containerClass: string;
} {
  if (type === "post_liked") {
    return {
      icon: Heart,
      containerClass:
        "bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm",
    };
  }
  if (type === "post_commented" || type === "new_message") {
    return {
      icon: MessageCircle,
      containerClass:
        "bg-gradient-to-br from-interlink-forest to-emerald-600 text-white shadow-sm",
    };
  }
  if (type === "new_post") {
    return {
      icon: Sparkles,
      containerClass:
        "bg-gradient-to-br from-amber-400 to-interlink-gold text-white shadow-sm",
    };
  }
  if (type === "session_scheduled" || type === "session_rescheduled") {
    return {
      icon: Video,
      containerClass:
        "bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm",
    };
  }
  if (type.startsWith("session_")) {
    return {
      icon: Calendar,
      containerClass:
        "bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm",
    };
  }
  if (type.startsWith("request_") || type === "info_requested") {
    return {
      icon: Users,
      containerClass:
        "bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm",
    };
  }
  if (type.startsWith("goal_") || type === "progress_submitted" || type === "mentor_feedback") {
    return {
      icon: Target,
      containerClass:
        "bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm",
    };
  }
  if (type.startsWith("streak_")) {
    return {
      icon: Flame,
      containerClass:
        "bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm",
    };
  }
  if (type === "verification_changed") {
    return {
      icon: ShieldCheck,
      containerClass:
        "bg-gradient-to-br from-interlink-forest to-teal-700 text-white shadow-sm",
    };
  }
  return {
    icon: Bell,
    containerClass:
      "bg-gradient-to-br from-slate-600 to-slate-800 text-white shadow-sm",
  };
}

export function NotificationsClient({
  initialNotifications,
}: {
  initialNotifications: NotificationItem[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [items, setItems] = useState(initialNotifications);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyBulk, setBusyBulk] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  function syncUnreadCount(list: NotificationItem[]) {
    setOptimisticUnreadNotifications(list.filter((n) => !n.isRead).length);
  }

  function toggleSelection(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleSelectAll() {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((n) => n.id));
    }
  }

  async function setSingleReadState(id: string, targetIsRead: boolean) {
    const target = items.find((n) => n.id === id);
    if (!target || target.isRead === targetIsRead) return;

    const previousItems = items;
    const nextItems = items.map((n) => (n.id === id ? { ...n, isRead: targetIsRead } : n));
    setItems(nextItems);
    syncUnreadCount(nextItems);

    try {
      const res = await fetch("/api/v1/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: id, isRead: targetIsRead }),
      });
      if (!res.ok) throw new Error("Failed");
      pushToast({
        kind: "info",
        title: targetIsRead ? "Marked as read" : "Marked as unread",
      });
    } catch {
      setItems(previousItems);
      syncUnreadCount(previousItems);
      pushToast({ kind: "error", title: "Unable to update notification status" });
    }
  }

  async function deleteSingleNotification(id: string) {
    const previousItems = items;
    const nextItems = items.filter((n) => n.id !== id);
    setItems(nextItems);
    setSelectedIds((prev) => prev.filter((item) => item !== id));
    syncUnreadCount(nextItems);

    try {
      const res = await fetch("/api/v1/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: id }),
      });
      if (!res.ok) throw new Error("Failed");
      pushToast({ kind: "info", title: "Notification deleted" });
    } catch {
      setItems(previousItems);
      syncUnreadCount(previousItems);
      pushToast({ kind: "error", title: "Unable to delete notification" });
    }
  }

  async function handleBulkReadState(targetIsRead: boolean) {
    if (selectedIds.length === 0 || busyBulk) return;
    setBusyBulk(true);
    const idsToUpdate = [...selectedIds];
    const previousItems = items;
    const nextItems = items.map((n) =>
      selectedSet.has(n.id) ? { ...n, isRead: targetIsRead } : n,
    );
    setItems(nextItems);
    syncUnreadCount(nextItems);

    try {
      const res = await fetch("/api/v1/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds: idsToUpdate, isRead: targetIsRead }),
      });
      if (!res.ok) throw new Error("Failed");
      setSelectedIds([]);
      setSelectMode(false);
      pushToast({
        kind: "success",
        title: `${idsToUpdate.length} notification${idsToUpdate.length === 1 ? "" : "s"} marked as ${targetIsRead ? "read" : "unread"}`,
      });
    } catch {
      setItems(previousItems);
      syncUnreadCount(previousItems);
      pushToast({ kind: "error", title: "Failed to update selected notifications" });
    } finally {
      setBusyBulk(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0 || busyBulk) return;
    setBusyBulk(true);
    const idsToDelete = [...selectedIds];
    const previousItems = items;
    const nextItems = items.filter((n) => !selectedSet.has(n.id));
    setItems(nextItems);
    syncUnreadCount(nextItems);

    try {
      const res = await fetch("/api/v1/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds: idsToDelete }),
      });
      if (!res.ok) throw new Error("Failed");
      setSelectedIds([]);
      setSelectMode(false);
      pushToast({
        kind: "success",
        title: `Deleted ${idsToDelete.length} notification${idsToDelete.length === 1 ? "" : "s"}`,
      });
    } catch {
      setItems(previousItems);
      syncUnreadCount(previousItems);
      pushToast({ kind: "error", title: "Failed to delete selected notifications" });
    } finally {
      setBusyBulk(false);
    }
  }

  const groupedSections = useMemo(() => {
    const buckets: Record<"Today" | "Yesterday" | "Others", NotificationItem[]> = {
      Today: [],
      Yesterday: [],
      Others: [],
    };
    for (const item of items) {
      buckets[getDateBucket(item.createdAt)].push(item);
    }
    return (["Today", "Yesterday", "Others"] as const)
      .filter((key) => buckets[key].length > 0)
      .map((key) => ({ label: key, rows: buckets[key] }));
  }, [items]);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      {/* Minimal Header: Back and Select only */}
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Go back"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-interlink-ink transition-colors hover:bg-interlink-surface focus-ring"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectMode((prev) => !prev);
              setSelectedIds([]);
            }}
            aria-label={selectMode ? "Exit selection mode" : "Select notifications"}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-ring ${
              selectMode
                ? "bg-interlink-forest text-white"
                : "bg-interlink-surface text-interlink-ink shadow-subtle hover:bg-interlink-forest/10 hover:text-interlink-forest"
            }`}
          >
            {selectMode ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Done</span>
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Select</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Bulk Action Toolbar */}
      {(selectMode || selectedIds.length > 0) && items.length > 0 && (
        <div
          role="region"
          aria-label="Bulk notification actions"
          className="sticky top-[76px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-interlink-surface p-3 shadow-card backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1.5 rounded-full bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest"
            >
              {selectedIds.length === items.length ? (
                <CheckSquare className="h-3.5 w-3.5 text-interlink-forest" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              <span>{selectedIds.length === items.length ? "Deselect all" : "Select all"}</span>
            </button>
            <span className="text-xs font-medium text-interlink-muted">
              {selectedIds.length} selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={selectedIds.length === 0 || busyBulk}
              onClick={() => void handleBulkReadState(false)}
              aria-label="Mark selected as unread"
              className="inline-flex items-center gap-1 rounded-full bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest disabled:opacity-40"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mark unread</span>
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || busyBulk}
              onClick={() => void handleBulkReadState(true)}
              aria-label="Mark selected as read"
              className="inline-flex items-center gap-1 rounded-full bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mark read</span>
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || busyBulk}
              onClick={() => void handleBulkDelete()}
              aria-label="Delete selected notifications"
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-500/20 disabled:opacity-40 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="You're all caught up"
          description="Notifications for posts, likes, comments, mentorship requests, sessions, goals, groups, and messages appear here."
        />
      ) : (
        <>
          <div className="space-y-5">
            {groupedSections.map((section) => (
              <section key={section.label} className="space-y-2.5">
                <h2 className="px-1 text-xs font-medium text-interlink-muted">
                  {section.label}
                </h2>
                <div className="space-y-2.5">
                  {section.rows.map((n) => {
                    const visual = getNotificationVisual(n.type);
                    const Icon = visual.icon;
                    const timeText = formatCompactTimestamp(n.createdAt, section.label);
                    const isSelected = selectedSet.has(n.id);

                    const cardClasses = `group relative flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-all ${
                      isSelected
                        ? "bg-interlink-forest/15 ring-2 ring-interlink-forest/45 shadow-subtle"
                        : !n.isRead
                          ? "bg-interlink-forest/[0.07] dark:bg-emerald-950/35 shadow-subtle hover:shadow-card"
                          : "bg-interlink-surface/75 opacity-85 hover:opacity-100 hover:bg-interlink-surface"
                    }`;

                    const rowContent = (
                      <>
                        <div className="relative shrink-0">
                          <div
                            className={`flex h-11 w-11 items-center justify-center rounded-full ${visual.containerClass}`}
                          >
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </div>
                          {!n.isRead && (
                            <span
                              aria-label="Unread"
                              className="absolute left-0 top-0 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-interlink-surface"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <p
                                className={`truncate text-sm ${
                                  n.isRead
                                    ? "font-medium text-interlink-ink/85"
                                    : "font-bold text-interlink-ink"
                                }`}
                              >
                                {n.title}
                              </p>
                              {!n.isRead && (
                                <span className="shrink-0 rounded-full bg-interlink-forest/15 px-1.5 py-0.5 text-[10px] font-semibold text-interlink-forest dark:text-emerald-300">
                                  New
                                </span>
                              )}
                            </div>
                            <span className="shrink-0 text-[11px] font-medium text-interlink-muted">
                              {timeText}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-interlink-muted">
                            {n.message}
                          </p>
                        </div>
                      </>
                    );

                    return (
                      <div key={n.id} data-notification-read={n.isRead ? "true" : "false"} className={cardClasses}>
                        {selectMode && (
                          <button
                            type="button"
                            onClick={() => toggleSelection(n.id)}
                            aria-label={isSelected ? `Deselect ${n.title}` : `Select ${n.title}`}
                            className="shrink-0 text-interlink-forest focus-ring rounded-md p-0.5"
                          >
                            {isSelected ? (
                              <CheckSquare className="h-5 w-5" aria-hidden="true" />
                            ) : (
                              <Square className="h-5 w-5 text-interlink-muted" aria-hidden="true" />
                            )}
                          </button>
                        )}

                        {selectMode ? (
                          <button
                            type="button"
                            onClick={() => toggleSelection(n.id)}
                            className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none"
                          >
                            {rowContent}
                          </button>
                        ) : n.actionUrl ? (
                          <Link
                            href={n.actionUrl}
                            onClick={() => void setSingleReadState(n.id, true)}
                            className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none"
                          >
                            {rowContent}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void setSingleReadState(n.id, !n.isRead)}
                            className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none"
                          >
                            {rowContent}
                          </button>
                        )}

                        {!selectMode && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void setSingleReadState(n.id, !n.isRead)}
                              aria-label={n.isRead ? "Mark as unread" : "Mark as read"}
                              title={n.isRead ? "Mark as unread" : "Mark as read"}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-interlink-muted transition-colors hover:bg-interlink-app-bg hover:text-interlink-forest focus-ring"
                            >
                              {n.isRead ? (
                                <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteSingleNotification(n.id)}
                              aria-label="Delete notification"
                              title="Delete notification"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-interlink-muted transition-colors hover:bg-rose-500/12 hover:text-rose-600 focus-ring dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
