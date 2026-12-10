"use client";

import React, { useMemo, useState } from "react";
import {
  MEMBERSHIP_TIERS,
  SUBSCRIPTION_STATUSES,
  type MembershipTier,
  type SubscriptionStatus,
} from "@interlink/types";
import { formatDateTime } from "@interlink/utils";
import { Briefcase, Eye, GraduationCap, ShieldAlert, UserCheck, Users, UserX } from "lucide-react";
import type { PendingModerationAction } from "./ModerationActionModal";

type OverviewUser = Awaited<
  ReturnType<typeof import("@/lib/admin-data").loadAdminOverviewData>
>["users"][number];

type RoleSegment = "mentors" | "mentees" | "all";
type StatusFilter = "all" | "active" | "suspended" | "deactivated";

export function UsersManagementPanel({
  users,
  onOpenProfile,
  onTriggerAction,
  onUpdateSubscription,
  onToggleFeatured,
}: {
  users: OverviewUser[];
  onOpenProfile: (userId: string) => void;
  onTriggerAction: (action: PendingModerationAction) => void;
  onUpdateSubscription: (
    userId: string,
    planSlug: MembershipTier,
    status: SubscriptionStatus,
  ) => Promise<void>;
  onToggleFeatured: (userId: string, nextFeatured: boolean) => Promise<void>;
}) {
  const [segment, setSegment] = useState<RoleSegment>("mentors");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");

  const mentorCount = useMemo(() => users.filter((u) => u.isMentor).length, [users]);
  const menteeCount = useMemo(() => users.filter((u) => u.isMentee).length, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (segment === "mentors" && !u.isMentor) return false;
      if (segment === "mentees" && !u.isMentee) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.username?.toLowerCase().includes(q) ?? false) ||
        (u.headline?.toLowerCase().includes(q) ?? false) ||
        u.planSlug.toLowerCase().includes(q)
      );
    });
  }, [users, segment, statusFilter, search]);

  return (
    <div className="space-y-4">
      {/* Segment Switcher: Mentors / Mentees / All */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-interlink-border bg-interlink-surface p-3 shadow-subtle">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "mentors", label: `Mentors (${mentorCount})`, icon: Briefcase },
              { id: "mentees", label: `Mentees (${menteeCount})`, icon: GraduationCap },
              { id: "all", label: `All Accounts (${users.length})`, icon: Users },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = segment === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSegment(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-interlink-forest text-white shadow-subtle"
                    : "bg-interlink-app-bg text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="rounded-full border border-interlink-border bg-interlink-app-bg px-3 py-1.5 text-xs font-medium text-interlink-ink"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="suspended">Suspended Only</option>
            <option value="deactivated">Deactivated Only</option>
          </select>

          <input
            type="search"
            placeholder="Search name, email, role, or tier..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-w-[220px] rounded-full border border-interlink-border bg-interlink-app-bg px-4 py-1.5 text-xs text-interlink-ink sm:w-64"
          />
        </div>
      </div>

      {/* Users Directory Table */}
      <div className="overflow-x-auto rounded-2xl border border-interlink-border bg-interlink-surface shadow-subtle">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-interlink-border text-interlink-muted">
              <th className="p-3.5 font-semibold">Member</th>
              <th className="p-3.5 font-semibold">Roles &amp; Verification</th>
              <th className="p-3.5 font-semibold">Posts</th>
              <th className="p-3.5 font-semibold">Plan &amp; Billing</th>
              <th className="p-3.5 font-semibold">Featured</th>
              <th className="p-3.5 font-semibold">Status &amp; Moderation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-interlink-border/60">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-xs text-interlink-muted">
                  No {segment === "all" ? "users" : segment} match your current search or filter.
                </td>
              </tr>
            ) : (
              filtered.map((u) => {
                const fullName = `${u.firstName} ${u.lastName}`.trim();
                return (
                  <tr key={u.id} className="hover:bg-interlink-app-bg/40">
                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(u.id)}
                        className="text-left group"
                      >
                        <p className="font-semibold text-interlink-ink group-hover:text-interlink-forest group-hover:underline">
                          {fullName}
                        </p>
                        <p className="text-[11px] text-interlink-muted">{u.email}</p>
                        <p className="text-[10px] text-interlink-muted">
                          Joined {formatDateTime(u.createdAt)}
                        </p>
                      </button>
                    </td>

                    <td className="p-3.5">
                      <div className="flex flex-wrap gap-1">
                        {u.roles.map((r) => (
                          <span
                            key={r}
                            className="rounded-full bg-interlink-app-bg px-2 py-0.5 text-[10px] font-semibold capitalize text-interlink-ink"
                          >
                            {r.replace("_", " ")}
                          </span>
                        ))}
                      </div>
                      {u.isMentor && u.verificationStatus && (
                        <p className="mt-1 text-[10px] capitalize text-interlink-muted">
                          Mentor: {u.verificationStatus}
                        </p>
                      )}
                    </td>

                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(u.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-interlink-app-bg px-2.5 py-1 text-[11px] font-semibold text-interlink-ink hover:bg-interlink-forest/15 hover:text-interlink-forest"
                      >
                        {u.publishedPostsCount} posts
                      </button>
                      {u.openReportsCount > 0 && (
                        <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-rose-500">
                          <ShieldAlert className="h-3 w-3" /> {u.openReportsCount} report(s)
                        </p>
                      )}
                    </td>

                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`Plan for ${fullName}`}
                          value={u.planSlug}
                          onChange={(e) =>
                            void onUpdateSubscription(
                              u.id,
                              e.target.value as MembershipTier,
                              u.subscriptionStatus as SubscriptionStatus,
                            )
                          }
                          className="rounded-lg border border-interlink-border bg-interlink-app-bg px-2 py-1 text-[11px]"
                        >
                          {MEMBERSHIP_TIERS.map((tier) => (
                            <option key={tier} value={tier}>
                              {tier}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Subscription status for ${fullName}`}
                          value={u.subscriptionStatus}
                          onChange={(e) =>
                            void onUpdateSubscription(
                              u.id,
                              u.planSlug as MembershipTier,
                              e.target.value as SubscriptionStatus,
                            )
                          }
                          className="rounded-lg border border-interlink-border bg-interlink-app-bg px-2 py-1 text-[11px]"
                        >
                          {SUBSCRIPTION_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>

                    <td className="p-3.5">
                      {u.isMentor ? (
                        <button
                          type="button"
                          onClick={() => void onToggleFeatured(u.id, !u.isFeaturedMentor)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            u.isFeaturedMentor
                              ? "bg-amber-500/20 text-amber-600 dark:text-amber-300"
                              : "border border-interlink-border text-interlink-muted hover:text-interlink-ink"
                          }`}
                        >
                          {u.isFeaturedMentor ? "Featured ★" : "Standard"}
                        </button>
                      ) : (
                        <span className="text-interlink-muted">—</span>
                      )}
                    </td>

                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                            u.status === "active"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-500"
                          }`}
                        >
                          {u.status}
                        </span>

                        <button
                          type="button"
                          onClick={() => onOpenProfile(u.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-interlink-border bg-interlink-app-bg px-2.5 py-1 text-[11px] font-semibold text-interlink-ink hover:border-interlink-forest"
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" /> Profile
                        </button>

                        {u.status === "active" ? (
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerAction({
                                kind: "suspend_user",
                                userId: u.id,
                                userName: fullName,
                                userEmail: u.email,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/25"
                          >
                            <UserX className="h-3 w-3" aria-hidden="true" /> Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerAction({
                                kind: "reactivate_user",
                                userId: u.id,
                                userName: fullName,
                                userEmail: u.email,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-interlink-forest/15 px-2.5 py-1 text-[11px] font-semibold text-interlink-forest hover:bg-interlink-forest/25"
                          >
                            <UserCheck className="h-3 w-3" aria-hidden="true" /> Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
