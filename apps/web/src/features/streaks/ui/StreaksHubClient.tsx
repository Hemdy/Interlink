"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  INDIVIDUAL_STREAK_MILESTONES,
  PARTNERSHIP_STREAK_MILESTONES,
  type StreakDetailsPayload,
  type StreakHealthState,
  type StreakNotificationSettingsItem,
} from "@interlink/types";
import { formatDate, formatDateTime } from "@interlink/utils";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  HelpCircle,
  Lock,
  PauseCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ErrorAlert } from "@/components/ui/Feedback";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useToast } from "@/components/ui/ToastProvider";

const COMMON_TIMEZONES = [
  "UTC",
  "Africa/Lagos",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function getStatusBadge(status: StreakHealthState): {
  label: string;
  tone: "forest" | "gold" | "danger" | "neutral" | "info" | "success" | "warning";
} {
  switch (status) {
    case "active":
      return { label: "Active", tone: "success" };
    case "at_risk":
      return { label: "At Risk", tone: "warning" };
    case "paused":
      return { label: "Paused (Protected)", tone: "info" };
    case "ended":
      return { label: "Ended (Archived)", tone: "neutral" };
    case "expired":
      return { label: "Expired — Restart Today", tone: "danger" };
    default:
      return { label: "Ready to Start", tone: "forest" };
  }
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-interlink-border/70 bg-interlink-app-bg/50 px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-interlink-ink">{label}</p>
        <p className="mt-0.5 text-[11px] text-interlink-muted">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-ring disabled:opacity-50 ${
          checked ? "bg-interlink-forest" : "bg-interlink-border"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export function StreaksHubClient({
  initialData,
}: {
  initialData: StreakDetailsPayload | null;
}) {
  const { pushToast } = useToast();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const requestedMentorshipId = searchParams.get("mentorshipId");

  const [data, setData] = useState<StreakDetailsPayload | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<
    "overview" | "partnership" | "achievements" | "settings"
  >(() => {
    if (requestedTab === "partnership") return "partnership";
    if (requestedTab === "achievements") return "achievements";
    if (requestedTab === "settings") return "settings";
    return "overview";
  });

  const [selectedMentorshipId, setSelectedMentorshipId] = useState<string>(
    () =>
      requestedMentorshipId ||
      initialData?.partnerships[0]?.mentorshipId ||
      "",
  );

  // Reflection / learning check-in modal state
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [reflectionTitle, setReflectionTitle] = useState("");
  const [reflectionBody, setReflectionBody] = useState("");
  const [reflectionMentorshipId, setReflectionMentorshipId] = useState("");
  const [submittingReflection, setSubmittingReflection] = useState(false);
  const [reflectionError, setReflectionError] = useState<string | null>(null);

  // Settings saving state
  const [settingsState, setSettingsState] =
    useState<StreakNotificationSettingsItem | null>(initialData?.settings ?? null);
  const [savingSettings, setSavingSettings] = useState(false);

  async function refreshStreaks() {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/v1/streaks", { cache: "no-store" });
      const json = (await res.json()) as {
        data?: StreakDetailsPayload;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message || "Unable to load Growth Streaks.");
      }
      setData(json.data);
      setSettingsState(json.data.settings);
      if (!selectedMentorshipId && json.data.partnerships[0]) {
        setSelectedMentorshipId(json.data.partnerships[0].mentorshipId);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Unable to load Growth Streaks.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialData) {
      void refreshStreaks();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedPartnership = useMemo(() => {
    if (!data || data.partnerships.length === 0) return null;
    return (
      data.partnerships.find((p) => p.mentorshipId === selectedMentorshipId) ??
      data.partnerships[0]!
    );
  }, [data, selectedMentorshipId]);

  const calendarWeeks = useMemo(() => {
    if (!data) return [];
    const weeks: Array<typeof data.calendarDays> = [];
    for (let i = 0; i < data.calendarDays.length; i += 7) {
      weeks.push(data.calendarDays.slice(i, i + 7));
    }
    return weeks;
  }, [data]);

  const unlockedMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of data?.achievements ?? []) {
      const key = `${a.scope}:${a.mentorshipId ?? "self"}:${a.milestoneKey}`;
      map.set(key, a.achievedAt);
    }
    return map;
  }, [data]);

  const detectedBrowserTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }, []);

  const timezoneOptions = useMemo(() => {
    return Array.from(
      new Set([
        detectedBrowserTz,
        settingsState?.timezone ?? "UTC",
        ...COMMON_TIMEZONES,
      ]),
    );
  }, [detectedBrowserTz, settingsState?.timezone]);

  async function handleSubmitReflection(e: React.FormEvent) {
    e.preventDefault();
    setReflectionError(null);
    setSubmittingReflection(true);
    try {
      const res = await fetch("/api/v1/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "learning_reflection",
          title: reflectionTitle,
          reflectionText: reflectionBody,
          mentorshipId: reflectionMentorshipId || null,
        }),
      });
      const json = (await res.json()) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setReflectionError(
          json.error?.message || "Could not record your learning reflection.",
        );
        return;
      }
      setCheckInOpen(false);
      setReflectionTitle("");
      setReflectionBody("");
      setReflectionMentorshipId("");
      pushToast({
        kind: "success",
        title: "Learning reflection verified!",
        description: "Your Growth Streak has been updated.",
      });
      await refreshStreaks();
    } catch {
      setReflectionError("Network error while saving your reflection.");
    } finally {
      setSubmittingReflection(false);
    }
  }

  async function savePreferences(patch: Partial<StreakNotificationSettingsItem>) {
    if (!settingsState) return;
    const optimistic = { ...settingsState, ...patch };
    setSettingsState(optimistic);
    setSavingSettings(true);
    try {
      const res = await fetch("/api/v1/streaks/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = (await res.json()) as {
        data?: { settings: StreakNotificationSettingsItem };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.settings) {
        throw new Error(json.error?.message || "Could not update preferences.");
      }
      setSettingsState(json.data.settings);
      pushToast({ kind: "success", title: "Streak preferences updated" });
      if (patch.timezone) {
        await refreshStreaks();
      }
    } catch (err) {
      setSettingsState(settingsState);
      pushToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Failed to save settings",
      });
    } finally {
      setSavingSettings(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-interlink-surface" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="h-44 animate-pulse rounded-2xl bg-interlink-surface" />
          <div className="h-44 animate-pulse rounded-2xl bg-interlink-surface" />
        </div>
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <Card>
        <ErrorAlert message={loadError} />
        <Button onClick={() => void refreshStreaks()} size="sm" className="mt-4">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try Again
        </Button>
      </Card>
    );
  }

  if (!data) return null;

  const { individual, partnerships, activities, achievements } = data;
  const indBadge = getStatusBadge(individual.status);

  return (
    <div className="space-y-6">
      {/* Compact Header Banner */}
      <Card className="border-interlink-border bg-gradient-to-br from-[#0e2419] via-[#10291d] to-[#132f21] text-[#edf6f1]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                <Flame className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-lg font-semibold text-white sm:text-xl">
                    Growth Streaks
                  </h1>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-200">
                    Private
                  </span>
                </div>
                <p className="text-xs text-emerald-100/75">
                  Visible only to you (and your active partner for shared weekly streaks).
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setReflectionError(null);
                setCheckInOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Log Reflection
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void refreshStreaks()}
              className="border-white/15 bg-white/5 text-white hover:bg-white/10"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
          {[
            { id: "overview" as const, label: "My Growth", icon: Flame },
            {
              id: "partnership" as const,
              label: `Our Growth (${partnerships.length})`,
              icon: Users,
            },
            {
              id: "achievements" as const,
              label: `Achievements (${achievements.length})`,
              icon: Award,
            },
            { id: "settings" as const, label: "Reminders & Timezone", icon: Bell },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-interlink-forest text-white shadow-sm"
                    : "bg-white/[0.06] text-emerald-100/80 hover:bg-white/15 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* TAB 1: MY GROWTH (INDIVIDUAL) */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Individual Overview Card */}
            <Card className="lg:col-span-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-forest">
                    My Growth Streak
                  </p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-display text-4xl font-semibold text-interlink-ink">
                      {individual.currentStreak}
                    </span>
                    <span className="text-sm text-interlink-muted">
                      {individual.currentStreak === 1 ? "day" : "days"}
                    </span>
                  </div>
                </div>
                <Badge tone={indBadge.tone}>{indBadge.label}</Badge>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-interlink-muted">
                {individual.statusExplanation}
              </p>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-interlink-app-bg/70 p-3 text-center">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-interlink-muted">
                    Longest
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-interlink-ink">
                    {individual.longestStreak}d
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-interlink-muted">
                    Total Days
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-interlink-ink">
                    {individual.totalQualifiedDays}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-interlink-muted">
                    Today
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-interlink-ink">
                    {individual.completedToday ? "Done" : "Pending"}
                  </p>
                </div>
              </div>

              {/* Next Milestone Progress */}
              <div className="mt-4 rounded-2xl border border-interlink-border/70 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-interlink-ink">
                    {individual.nextMilestone
                      ? `Next: ${individual.nextMilestone.title} (${individual.nextMilestone.threshold}d)`
                      : "Legendary Growth Complete"}
                  </span>
                  <span className="font-semibold text-interlink-forest">
                    {individual.progressToNextPercent}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-interlink-app-bg">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-interlink-forest transition-all duration-500"
                    style={{ width: `${individual.progressToNextPercent}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-interlink-muted">
                  Timezone: {individual.timezone} &middot; Max 1 streak day per calendar day
                </p>
              </div>
            </Card>

            {/* 84-Day Activity Calendar */}
            <Card className="lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-interlink-ink">
                    12-Week Learning Calendar
                  </h2>
                  <p className="text-xs text-interlink-muted">
                    Daily verified learning tasks, goals, progress updates, and reflections.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-interlink-muted">
                  <span>Less</span>
                  <span className="h-3 w-3 rounded-[3px] bg-interlink-app-bg ring-1 ring-interlink-border" />
                  <span className="h-3 w-3 rounded-[3px] bg-emerald-500/40" />
                  <span className="h-3 w-3 rounded-[3px] bg-interlink-forest" />
                  <span>More</span>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto pb-1">
                <div className="inline-grid grid-flow-col gap-1.5">
                  {calendarWeeks.map((week, wi) => (
                    <div key={wi} className="grid grid-rows-7 gap-1.5">
                      {week.map((day) => {
                        const intensity =
                          day.count === 0
                            ? "bg-interlink-app-bg ring-1 ring-interlink-border/60"
                            : day.count === 1
                              ? "bg-emerald-500/55"
                              : "bg-interlink-forest ring-1 ring-emerald-400/50";
                        return (
                          <div
                            key={day.dateKey}
                            title={`${day.dateKey}: ${day.count} verified ${
                              day.count === 1 ? "activity" : "activities"
                            }`}
                            className={`h-4 w-4 rounded-[4px] transition-transform hover:scale-110 sm:h-4.5 sm:w-4.5 ${intensity}`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-interlink-border/60 pt-3 text-xs">
                <span className="text-interlink-muted">
                  Complete a milestone, goal progress update, or learning reflection to light up today.
                </span>
                <div className="flex items-center gap-3">
                  <Link
                    href="/goals"
                    className="font-semibold text-interlink-forest hover:underline"
                  >
                    Open Goals
                  </Link>
                  <Link
                    href="/learn"
                    className="font-semibold text-interlink-forest hover:underline"
                  >
                    Explore Learn
                  </Link>
                </div>
              </div>
            </Card>
          </div>

          {/* Recent Verified Activities & Rules Guide */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                Verified Activity History
              </h2>
              {activities.length === 0 ? (
                <div className="mt-4 rounded-2xl bg-interlink-app-bg/60 p-6 text-center">
                  <Sparkles className="mx-auto h-6 w-6 text-interlink-forest" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold text-interlink-ink">
                    No qualifying activities logged yet
                  </p>
                  <p className="mt-1 text-xs text-interlink-muted">
                    Log a learning reflection, submit goal progress, or complete a mentorship milestone to earn your first streak day.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setCheckInOpen(true)}
                    className="mt-3"
                  >
                    Log Learning Reflection
                  </Button>
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-interlink-border/60">
                  {activities.slice(0, 12).map((act) => (
                    <li
                      key={act.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-interlink-ink">
                            {act.label}
                          </span>
                          <Badge tone={act.scope === "partnership" ? "gold" : "forest"}>
                            {act.scope === "partnership"
                              ? `Our Growth${act.partnerName ? ` · ${act.partnerName}` : ""}`
                              : "My Growth"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-interlink-muted">
                          Period {act.periodKey} &middot; {formatDateTime(act.occurredAt)}
                        </p>
                      </div>
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-500"
                        aria-hidden="true"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="lg:col-span-5">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-interlink-ink">
                  How Growth Streaks Work
                </h2>
              </div>
              <div className="mt-3 space-y-3 text-xs leading-relaxed text-interlink-muted">
                <div>
                  <p className="font-semibold text-interlink-ink">What counts (My Growth):</p>
                  <p>
                    Completing learning tasks/milestones, completing goals, submitting progress updates, logging learning reflections, or completing learning modules. Multiple actions on the same day count as 1 streak day.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-interlink-ink">What counts (Our Growth):</p>
                  <p>
                    Weekly periods run Monday–Sunday in your connection&apos;s timezone. A week completes only when both the mentor AND the mentee complete a qualifying action that week.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-interlink-ink">What does NOT count:</p>
                  <p>
                    Simply opening the app, liking/commenting on posts, following users, or sending ordinary chat messages.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-interlink-ink">Paused &amp; Expired protection:</p>
                  <p>
                    Pausing a mentorship suspends weekly partnership streak penalties cleanly. Longest streaks and unlocked milestones are always preserved.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: OUR GROWTH (PARTNERSHIPS) */}
      {activeTab === "partnership" && (
        <div className="space-y-6">
          {partnerships.length === 0 ? (
            <Card className="p-8 text-center">
              <Users className="mx-auto h-8 w-8 text-interlink-forest" aria-hidden="true" />
              <h2 className="mt-3 font-display text-base font-semibold text-interlink-ink">
                No mentorship partnerships yet
              </h2>
              <p className="mx-auto mt-1 max-w-md text-xs text-interlink-muted">
                Every active mentor–mentee connection has its own private weekly Growth Streak. Connect with a mentor or accept a mentee request to start.
              </p>
              <Link
                href="/mentors"
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-interlink-forest px-4 py-2 text-xs font-semibold text-white hover:bg-interlink-forest-hover"
              >
                Explore Mentors <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Card>
          ) : (
            <>
              {/* Partnership Connection Selector */}
              <div className="flex flex-wrap items-center gap-2">
                {partnerships.map((p) => {
                  const selected = selectedPartnership?.mentorshipId === p.mentorshipId;
                  return (
                    <button
                      key={p.mentorshipId}
                      type="button"
                      onClick={() => setSelectedMentorshipId(p.mentorshipId)}
                      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-interlink-forest bg-interlink-forest text-white"
                          : "border-interlink-border bg-interlink-surface text-interlink-ink hover:border-interlink-forest"
                      }`}
                    >
                      <UserAvatar
                        src={p.partnerImage}
                        firstName={p.partnerName}
                        lastName=""
                        size="sm"
                        className="h-5 w-5 border-0"
                      />
                      <span>{p.partnerName}</span>
                      <span className="opacity-80">({p.currentStreak}w)</span>
                    </button>
                  );
                })}
              </div>

              {selectedPartnership && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Partnership Summary Card */}
                  <Card className="lg:col-span-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-forest">
                          Partnership Streak ({selectedPartnership.viewerRole})
                        </p>
                        <div className="mt-2 flex items-baseline gap-2">
                          <span className="font-display text-4xl font-semibold text-interlink-ink">
                            {selectedPartnership.currentStreak}
                          </span>
                          <span className="text-sm text-interlink-muted">
                            {selectedPartnership.currentStreak === 1 ? "week" : "weeks"}
                          </span>
                        </div>
                      </div>
                      <Badge tone={getStatusBadge(selectedPartnership.status).tone}>
                        {getStatusBadge(selectedPartnership.status).label}
                      </Badge>
                    </div>

                    <p className="mt-3 text-xs leading-relaxed text-interlink-muted">
                      {selectedPartnership.statusExplanation}
                    </p>

                    {selectedPartnership.status === "paused" && (
                      <div className="mt-3 flex items-start gap-2 rounded-2xl bg-sky-500/10 p-3 text-xs text-sky-300">
                        <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Paused weeks are excluded automatically so neither participant is penalized while paused.
                        </span>
                      </div>
                    )}

                    {selectedPartnership.status === "expired" && (
                      <div className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs text-amber-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Restart this week by having both mentor and mentee complete one qualifying action before Sunday night.
                        </span>
                      </div>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-2xl border border-interlink-border/70 p-3">
                        <p className="text-[10px] uppercase tracking-wider text-interlink-muted">
                          Mentor This Week
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 font-semibold text-interlink-ink">
                          {selectedPartnership.currentWeek.mentorContributed ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              Completed
                            </>
                          ) : (
                            <>
                              <Clock className="h-4 w-4 text-amber-400" />
                              Pending
                            </>
                          )}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-interlink-border/70 p-3">
                        <p className="text-[10px] uppercase tracking-wider text-interlink-muted">
                          Mentee This Week
                        </p>
                        <p className="mt-1 flex items-center gap-1.5 font-semibold text-interlink-ink">
                          {selectedPartnership.currentWeek.menteeContributed ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              Completed
                            </>
                          ) : (
                            <>
                              <Clock className="h-4 w-4 text-amber-400" />
                              Pending
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-interlink-border/60 pt-3 text-xs">
                      <span className="text-interlink-muted">
                        Longest: <strong className="text-interlink-ink">{selectedPartnership.longestStreak}w</strong> &middot; TZ: {selectedPartnership.timezone}
                      </span>
                      <Link
                        href={`/mentorships/${selectedPartnership.mentorshipId}`}
                        className="inline-flex items-center gap-1 font-semibold text-interlink-forest hover:underline"
                      >
                        Open Workspace <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </Card>

                  {/* Weekly Tracker (Last 8 Weeks Mon-Sun) */}
                  <Card className="lg:col-span-7">
                    <h2 className="font-display text-base font-semibold text-interlink-ink">
                      Weekly Partnership Tracker (Mon–Sun)
                    </h2>
                    <p className="mt-0.5 text-xs text-interlink-muted">
                      Both mentor and mentee must contribute during the same Monday–Sunday week.
                    </p>

                    <div className="mt-4 space-y-2">
                      {selectedPartnership.recentWeeks.map((week, idx) => (
                        <div
                          key={week.weekStartDate}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-interlink-border/70 bg-interlink-app-bg/40 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <Calendar className="h-3.5 w-3.5 text-interlink-muted" aria-hidden="true" />
                            <span className="font-semibold text-interlink-ink">
                              {idx === 0 ? "This Week" : `${week.weekStartDate}`}
                            </span>
                            <span className="text-[11px] text-interlink-muted">
                              ({week.weekStartDate} – {week.weekEndDate})
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                week.mentorContributed
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-interlink-surface text-interlink-muted"
                              }`}
                            >
                              Mentor {week.mentorContributed ? "✓" : "–"}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                week.menteeContributed
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-interlink-surface text-interlink-muted"
                              }`}
                            >
                              Mentee {week.menteeContributed ? "✓" : "–"}
                            </span>
                            {week.isPausedWeek ? (
                              <Badge tone="info">Paused</Badge>
                            ) : week.weekCompleted ? (
                              <Badge tone="success">Completed</Badge>
                            ) : idx === 0 ? (
                              <Badge tone="warning">In Progress</Badge>
                            ) : (
                              <Badge tone="neutral">Missed</Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: ACHIEVEMENTS & MILESTONES */}
      {activeTab === "achievements" && (
        <div className="space-y-6">
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-interlink-ink">
                  My Growth Milestones
                </h2>
                <p className="text-xs text-interlink-muted">
                  Earned permanently for consecutive daily learning streaks.
                </p>
              </div>
              <Badge tone="forest">Best: {individual.longestStreak} days</Badge>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {INDIVIDUAL_STREAK_MILESTONES.map((m) => {
                const achievedAt = unlockedMap.get(`individual:self:${m.key}`);
                const unlocked = Boolean(achievedAt);
                return (
                  <div
                    key={m.key}
                    className={`rounded-2xl border p-4 transition-all ${
                      unlocked
                        ? "border-emerald-500/40 bg-emerald-500/10 shadow-subtle"
                        : "border-interlink-border/60 bg-interlink-app-bg/40 opacity-75"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
                          unlocked
                            ? "bg-amber-500/20 text-amber-400"
                            : "bg-interlink-surface text-interlink-muted"
                        }`}
                      >
                        {unlocked ? (
                          <Award className="h-4 w-4 animate-pulse" aria-hidden="true" />
                        ) : (
                          <Lock className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                      <span className="text-xs font-semibold text-interlink-ink">
                        {m.threshold}d
                      </span>
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-interlink-ink">
                      {m.title}
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-interlink-muted">
                      {m.description}
                    </p>
                    <p className="mt-2 text-[10px] font-medium text-emerald-400">
                      {achievedAt ? `Unlocked ${formatDate(achievedAt)}` : "Locked"}
                    </p>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-interlink-ink">
                  Our Growth Partnership Milestones
                </h2>
                <p className="text-xs text-interlink-muted">
                  Unlocked together when both mentor and mentee sustain weekly streaks.
                </p>
              </div>
              {selectedPartnership && (
                <Badge tone="gold">{selectedPartnership.partnerName}</Badge>
              )}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {PARTNERSHIP_STREAK_MILESTONES.map((m) => {
                const unlockedMatch = achievements.find(
                  (a) =>
                    a.scope === "partnership" &&
                    a.milestoneKey === m.key &&
                    (!selectedPartnership ||
                      a.mentorshipId === selectedPartnership.mentorshipId),
                );
                const unlocked = Boolean(unlockedMatch);
                return (
                  <div
                    key={m.key}
                    className={`rounded-2xl border p-4 transition-all ${
                      unlocked
                        ? "border-interlink-gold/40 bg-amber-500/10 shadow-subtle"
                        : "border-interlink-border/60 bg-interlink-app-bg/40 opacity-75"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
                          unlocked
                            ? "bg-interlink-gold/20 text-interlink-gold"
                            : "bg-interlink-surface text-interlink-muted"
                        }`}
                      >
                        {unlocked ? (
                          <Flame className="h-4 w-4 animate-pulse" aria-hidden="true" />
                        ) : (
                          <Lock className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                      <span className="text-xs font-semibold text-interlink-ink">
                        {m.threshold}w
                      </span>
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-interlink-ink">
                      {m.title}
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-interlink-muted">
                      {m.description}
                    </p>
                    <p className="mt-2 text-[10px] font-medium text-amber-400">
                      {unlockedMatch
                        ? `Unlocked ${formatDate(unlockedMatch.achievedAt)}`
                        : "Locked"}
                    </p>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: REMINDERS & TIMEZONE SETTINGS */}
      {activeTab === "settings" && settingsState && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-5">
            <div>
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                Timezone &amp; Reminder Schedule
              </h2>
              <p className="mt-1 text-xs text-interlink-muted">
                Calendar days reset at midnight in your configured local timezone.
              </p>
            </div>

            <Select
              label="My Local Timezone"
              value={settingsState.timezone}
              disabled={savingSettings}
              onChange={(e) => void savePreferences({ timezone: e.target.value })}
            >
              {timezoneOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>

            {detectedBrowserTz !== settingsState.timezone && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingSettings}
                onClick={() => void savePreferences({ timezone: detectedBrowserTz })}
              >
                Use Detected Browser Timezone ({detectedBrowserTz})
              </Button>
            )}

            <Select
              label="Preferred Daily Reminder Hour"
              value={String(settingsState.reminderHourLocal)}
              disabled={savingSettings}
              onChange={(e) =>
                void savePreferences({ reminderHourLocal: Number(e.target.value) })
              }
            >
              {[8, 12, 16, 18, 19, 20, 21].map((hr) => (
                <option key={hr} value={hr}>
                  {hr > 12 ? `${hr - 12}:00 PM` : hr === 12 ? "12:00 PM" : `${hr}:00 AM`} (local)
                </option>
              ))}
            </Select>
          </Card>

          <Card className="space-y-4 lg:col-span-7">
            <div>
              <h2 className="font-display text-base font-semibold text-interlink-ink">
                Streak Notification Controls
              </h2>
              <p className="mt-1 text-xs text-interlink-muted">
                Manage My Growth and Our Growth reminders independently across in-app and Web Push delivery.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-forest">
                My Growth (Individual)
              </p>
              <ToggleRow
                label="Daily Learning Reminder"
                description="Remind me if I haven't completed a qualifying activity today."
                checked={settingsState.individualRemindersEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    individualRemindersEnabled: !settingsState.individualRemindersEnabled,
                  })
                }
              />
              <ToggleRow
                label="Streak-at-Risk Alert"
                description="Alert me before midnight when an active streak is about to reset."
                checked={settingsState.individualAtRiskEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    individualAtRiskEnabled: !settingsState.individualAtRiskEnabled,
                  })
                }
              />
              <ToggleRow
                label="Individual Milestone Notifications"
                description="Celebrate 3d, 7d, 14d, 30d, 60d, 100d, and 365d unlocks."
                checked={settingsState.individualMilestoneEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    individualMilestoneEnabled: !settingsState.individualMilestoneEnabled,
                  })
                }
              />
            </div>

            <div className="space-y-2 border-t border-interlink-border/60 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-gold">
                Our Growth (Partnerships)
              </p>
              <ToggleRow
                label="Weekly Partnership Reminder"
                description="Remind me mid-week if I haven't logged my mentorship contribution yet."
                checked={settingsState.partnershipRemindersEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    partnershipRemindersEnabled: !settingsState.partnershipRemindersEnabled,
                  })
                }
              />
              <ToggleRow
                label="Partnership Streak-at-Risk Alert"
                description="Sunday reminder before the weekly window closes."
                checked={settingsState.partnershipAtRiskEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    partnershipAtRiskEnabled: !settingsState.partnershipAtRiskEnabled,
                  })
                }
              />
              <ToggleRow
                label="Weekly Completion Notifications"
                description="Notify me when both mentor and mentee complete the same week."
                checked={settingsState.partnershipCompletedEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    partnershipCompletedEnabled: !settingsState.partnershipCompletedEnabled,
                  })
                }
              />
              <ToggleRow
                label="Partnership Milestone Notifications"
                description="Celebrate shared 1w–52w partnership achievements."
                checked={settingsState.partnershipMilestoneEnabled}
                disabled={savingSettings}
                onToggle={() =>
                  void savePreferences({
                    partnershipMilestoneEnabled: !settingsState.partnershipMilestoneEnabled,
                  })
                }
              />
            </div>
          </Card>
        </div>
      )}

      {/* LOG LEARNING REFLECTION MODAL */}
      <Modal
        open={checkInOpen}
        onClose={() => !submittingReflection && setCheckInOpen(false)}
        title="Log Learning Reflection"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmitReflection} className="space-y-4">
          <div className="flex items-center gap-2 rounded-2xl bg-interlink-forest/10 px-3.5 py-2.5 text-xs text-interlink-forest">
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Submit a genuine reflection (min 20 characters) to count toward your Growth Streak.
            </span>
          </div>

          {reflectionError && <ErrorAlert message={reflectionError} />}

          <Input
            label="Reflection Topic"
            placeholder="e.g., System Design Trade-offs Practice"
            value={reflectionTitle}
            onChange={(e) => setReflectionTitle(e.target.value)}
            required
          />

          <Textarea
            label="What did you learn or apply today?"
            rows={4}
            placeholder="Summarize the concept, milestone progress, or mentor feedback you applied today..."
            value={reflectionBody}
            onChange={(e) => setReflectionBody(e.target.value)}
            required
          />

          {partnerships.some(
            (p) => p.mentorshipStatus === "active" && p.viewerRole === "mentee",
          ) && (
            <Select
              label="Link to Active Mentorship (Optional — reflects on mentor feedback)"
              value={reflectionMentorshipId}
              onChange={(e) => setReflectionMentorshipId(e.target.value)}
            >
              <option value="">Personal learning only (My Growth)</option>
              {partnerships
                .filter(
                  (p) => p.mentorshipStatus === "active" && p.viewerRole === "mentee",
                )
                .map((p) => (
                  <option key={p.mentorshipId} value={p.mentorshipId}>
                    With {p.partnerName} (My Growth + Our Growth)
                  </option>
                ))}
            </Select>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCheckInOpen(false)}
              disabled={submittingReflection}
            >
              Cancel
            </Button>
            <Button type="submit" loading={submittingReflection}>
              Save Reflection
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
