"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate } from "@interlink/utils";
import type { MentorshipGroupSummary } from "@interlink/types";
import {
  ChevronRight,
  Compass,
  Link2,
  PhoneCall,
  Plus,
  ShieldCheck,
  Users,
  Video,
  X,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorAlert } from "@/components/ui/Feedback";
import { Input, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { UserAvatar } from "@/components/ui/UserAvatar";

export interface MentorshipListCardItem {
  id: string;
  status: string;
  roleLabel: string;
  partnerName: string;
  partnerImage: string | null;
  agreedExpectations: string | null;
  startDate: string;
}

export function MentorshipsAndGroupsClient({
  isMentor,
  mentorshipsList,
  initialMyGroups,
  initialDiscoverableGroups,
  section = "all",
}: {
  isMentor: boolean;
  mentorshipsList: MentorshipListCardItem[];
  initialMyGroups: MentorshipGroupSummary[];
  initialDiscoverableGroups: MentorshipGroupSummary[];
  section?: "mentorships" | "groups" | "all";
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [myGroups, setMyGroups] = useState<MentorshipGroupSummary[]>(initialMyGroups);
  const [discoverableGroups, setDiscoverableGroups] = useState<MentorshipGroupSummary[]>(
    initialDiscoverableGroups,
  );
  const [inviteInput, setInviteInput] = useState("");
  const [joiningInvite, setJoiningInvite] = useState(false);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);

  // Create Group modal (Mentor only)
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("Career Growth");
  const [description, setDescription] = useState("");
  const [maxMembers, setMaxMembers] = useState("25");
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);

  async function refreshGroupsList() {
    try {
      const res = await fetch("/api/v1/groups", { cache: "no-store" });
      const json = (await res.json()) as {
        data?: {
          myGroups: MentorshipGroupSummary[];
          discoverableGroups: MentorshipGroupSummary[];
        };
      };
      if (res.ok && json.data) {
        setMyGroups(json.data.myGroups);
        setDiscoverableGroups(json.data.discoverableGroups);
      }
    } catch {
      // ignore silent refresh failures
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/v1/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          topic: topic.trim() || "Mentorship",
          description: description.trim(),
          maxMembers: Number.parseInt(maxMembers, 10) || 25,
          isDiscoverable,
          requireApproval,
        }),
      });
      const json = (await res.json()) as {
        data?: { group: { id: string } };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.group) {
        setCreateError(json.error?.message ?? "Unable to create mentorship group.");
        return;
      }

      pushToast({ kind: "success", title: "Mentorship group created!" });
      setCreateOpen(false);
      setName("");
      setDescription("");
      router.push(`/groups/${json.data.group.id}`);
    } catch {
      setCreateError("Network error creating mentorship group.");
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinByInvite(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = inviteInput.trim();
    if (!trimmed) return;
    setJoiningInvite(true);
    try {
      const res = await fetch("/api/v1/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: trimmed }),
      });
      const json = (await res.json()) as {
        data?: { groupId: string };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.groupId) {
        pushToast({
          kind: "error",
          title: json.error?.message ?? "Invalid invitation code or link.",
        });
        return;
      }
      setInviteInput("");
      pushToast({ kind: "success", title: "Joined group room!" });
      router.push(`/groups/${json.data.groupId}`);
    } catch {
      pushToast({ kind: "error", title: "Network error joining group." });
    } finally {
      setJoiningInvite(false);
    }
  }

  async function handleJoinDiscoverableGroup(groupId: string) {
    setJoiningGroupId(groupId);
    try {
      const res = await fetch(`/api/v1/groups/${groupId}/members`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        data?: { status: string; groupId: string };
        error?: { message: string };
      };
      if (!res.ok || !json.data) {
        pushToast({ kind: "error", title: json.error?.message ?? "Unable to join group" });
        return;
      }

      await refreshGroupsList();
      if (json.data.status === "active") {
        pushToast({ kind: "success", title: "Welcome to the mentorship group!" });
        router.push(`/groups/${groupId}`);
      } else {
        pushToast({
          kind: "info",
          title: "Join request submitted",
          description: "Your mentor admin will review your request.",
        });
      }
    } catch {
      pushToast({ kind: "error", title: "Network error joining group" });
    } finally {
      setJoiningGroupId(null);
    }
  }

  const showGroupsSection = section === "all" || section === "groups";
  const showMentorshipsSection = section === "all" || section === "mentorships";

  return (
    <div className="space-y-8">
      {/* SECTION 1: MENTORSHIP GROUPS */}
      {showGroupsSection && (
      <section aria-label="Mentorship Groups" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-interlink-ink">
                Mentorship Groups
              </h2>
              <Badge tone="forest">{myGroups.length} joined</Badge>
            </div>
            <p className="mt-0.5 text-xs text-interlink-muted">
              {isMentor
                ? "Create rooms for cohorts, start live group calls, invite mentees, and manage members."
                : "Tap any group card to enter the room, chat with peers, or join your mentor's call."}
            </p>
          </div>

          {isMentor && (
            <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Group
            </Button>
          )}
        </div>

        {/* Invite Link Join Bar */}
        <form
          onSubmit={handleJoinByInvite}
          className="flex flex-col gap-2 rounded-2xl bg-interlink-surface p-3.5 shadow-subtle sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-interlink-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder="Paste a group invite link or invite code (e.g., A1B2C3D4)"
              aria-label="Group invite code or link"
              className="w-full rounded-xl bg-interlink-app-bg py-2.5 pl-9 pr-3 text-xs text-interlink-ink placeholder:text-interlink-muted focus:outline-none focus:ring-2 focus:ring-interlink-forest/40"
            />
          </div>
          <Button type="submit" size="sm" loading={joiningInvite} disabled={!inviteInput.trim()}>
            Join by Invite
          </Button>
        </form>

        {/* Active / Pending Joined Groups Grid */}
        {myGroups.length === 0 ? (
          <Card className="p-6 text-center">
            <Users className="mx-auto h-6 w-6 text-interlink-muted" aria-hidden="true" />
            <h3 className="mt-2 font-display text-sm font-semibold text-interlink-ink">
              {isMentor ? "No mentorship groups yet" : "You haven't joined a group yet"}
            </h3>
            <p className="mt-1 text-xs text-interlink-muted">
              {isMentor
                ? "Create your first mentorship group to share group messages, invites, and calls."
                : "Discover open mentor groups below or paste an invitation link above."}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {myGroups.map((group) => {
              const hasActiveCall = Boolean(group.activeCallStartedAt && group.activeCallRoomUrl);
              const hasScheduledCall = Boolean(
                !hasActiveCall && group.activeCallScheduledFor && group.activeCallRoomUrl,
              );
              return (
                <Link
                  key={group.id}
                  href={`/groups/${group.id}`}
                  className="group block rounded-2xl focus-ring"
                >
                  <Card className="flex h-full flex-col justify-between transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-card">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-interlink-forest/12 text-interlink-forest">
                            <Users className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
                                {group.topic}
                              </span>
                              {group.viewerRole === "admin" && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-interlink-forest/12 px-1.5 py-0.5 text-[10px] font-semibold text-interlink-forest">
                                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                  Admin
                                </span>
                              )}
                            </div>
                            <h3 className="mt-0.5 truncate font-display text-base font-semibold text-interlink-ink transition-colors group-hover:text-interlink-forest">
                              {group.name}
                            </h3>
                          </div>
                        </div>

                        {hasActiveCall ? (
                          <Badge tone="forest" className="shrink-0">
                            <PhoneCall className="mr-1 inline h-3 w-3" aria-hidden="true" />
                            Live Call
                          </Badge>
                        ) : hasScheduledCall ? (
                          <Badge tone="info" className="shrink-0">
                            <Video className="mr-1 inline h-3 w-3" aria-hidden="true" />
                            Call Planned
                          </Badge>
                        ) : group.viewerStatus === "pending" ? (
                          <Badge tone="warning" className="shrink-0">
                            Pending
                          </Badge>
                        ) : (
                          <Badge tone="neutral" className="shrink-0">
                            {group.activeMemberCount}/{group.maxMembers}
                          </Badge>
                        )}
                      </div>

                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-interlink-muted">
                        {group.description}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between pt-2 text-xs text-interlink-muted">
                      <span>Led by {group.mentorName}</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-interlink-forest transition-transform group-hover:translate-x-0.5">
                        Enter Room <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}

        {/* Discoverable Mentorship Groups */}
        {discoverableGroups.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-interlink-forest" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-interlink-ink">
                Discover Available Groups
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {discoverableGroups.map((group) => (
                <Card key={`disc-${group.id}`} className="flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-forest">
                          {group.topic}
                        </p>
                        <h4 className="mt-0.5 font-display text-base font-semibold text-interlink-ink">
                          {group.name}
                        </h4>
                      </div>
                      <Badge tone="neutral">
                        {group.activeMemberCount}/{group.maxMembers} members
                      </Badge>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-interlink-muted">
                      {group.description}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 pt-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UserAvatar
                        src={group.mentorImage}
                        firstName={group.mentorName.split(" ")[0] ?? "M"}
                        lastName={group.mentorName.split(" ").slice(1).join(" ")}
                        size="xs"
                      />
                      <span className="truncate text-xs text-interlink-muted">
                        {group.mentorName}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      loading={joiningGroupId === group.id}
                      onClick={() => void handleJoinDiscoverableGroup(group.id)}
                    >
                      {group.requireApproval ? "Request Join" : "Join Group"}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
      </section>
      )}

      {/* SECTION 2: 1-ON-1 MENTORSHIPS */}
      {showMentorshipsSection && (
      <section aria-label="1-on-1 Mentorships" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-interlink-ink">
              {isMentor ? "My Mentees (1-on-1)" : "My Mentors (1-on-1)"}
            </h2>
            <p className="mt-0.5 text-xs text-interlink-muted">
              Select a card to open your private mentorship workspace, goals, and sessions.
            </p>
          </div>
        </div>

        {mentorshipsList.length === 0 ? (
          <EmptyState
            title="No 1-on-1 mentorship relationships yet"
            description="Once a mentorship request is accepted, your dedicated workspace with goals, sessions, and private messaging opens here."
            action={
              <Link
                href="/mentors"
                className="inline-flex items-center rounded-full bg-interlink-forest px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-interlink-forest-hover"
              >
                Browse Mentors
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {mentorshipsList.map((m) => (
              <Link
                key={m.id}
                href={`/mentorships/${m.id}`}
                className="group block rounded-2xl focus-ring"
              >
                <Card className="flex h-full flex-col justify-between transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-card">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        <div className="relative shrink-0">
                          <UserAvatar
                            src={m.partnerImage}
                            firstName={m.partnerName.split(" ")[0] ?? "P"}
                            lastName={m.partnerName.split(" ").slice(1).join(" ")}
                            size="md"
                          />
                          {m.status === "active" && (
                            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-interlink-surface" />
                          )}
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
                            {m.roleLabel}
                          </p>
                          <h3 className="mt-0.5 font-display text-lg font-semibold text-interlink-ink transition-colors group-hover:text-interlink-forest">
                            {m.partnerName}
                          </h3>
                        </div>
                      </div>
                      <Badge
                        tone={
                          m.status === "active"
                            ? "forest"
                            : m.status === "completed"
                              ? "info"
                              : "warning"
                        }
                      >
                        {m.status}
                      </Badge>
                    </div>

                    {m.agreedExpectations && (
                      <p className="mt-3 line-clamp-2 text-sm text-interlink-muted">
                        {m.agreedExpectations}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between pt-2 text-xs text-interlink-muted">
                    <span>Started {formatDate(m.startDate)}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-interlink-forest transition-transform group-hover:translate-x-0.5">
                      Open details <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Mentor Create Group Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Mentorship Group"
        maxWidthClass="max-w-lg"
        containerClassName="overflow-hidden rounded-3xl border border-interlink-border/80 bg-interlink-surface shadow-modal"
        hideCloseButton
      >
        <div className="flex items-start justify-between gap-4 border-b border-interlink-border/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-interlink-forest/12 text-interlink-forest">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold leading-tight text-interlink-ink">
                Create Mentorship Group
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-interlink-muted">
                Set up a shared cohort room for group messaging, invite links, and live calls.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-interlink-border/80 text-interlink-muted transition-colors hover:bg-interlink-app-bg hover:text-interlink-ink focus-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleCreateGroup} className="space-y-5 p-6">
          {createError && <ErrorAlert message={createError} />}

          <div className="space-y-4">
            <Input
              label="Group Name"
              name="groupName"
              placeholder="e.g., Frontend System Design Circle"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <Input
                  label="Topic / Focus"
                  name="groupTopic"
                  placeholder="e.g., Frontend Architecture"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-4">
                <Input
                  label="Max Members"
                  name="groupMaxMembers"
                  type="number"
                  min={2}
                  max={200}
                  value={maxMembers}
                  onChange={(e) => setMaxMembers(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {["Career Growth", "System Design", "Frontend", "Interview Prep"].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setTopic(chip)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    topic === chip
                      ? "bg-interlink-forest/15 text-interlink-forest"
                      : "border border-interlink-border/80 bg-interlink-app-bg/70 text-interlink-muted hover:border-interlink-forest/40 hover:text-interlink-ink"
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>

            <Textarea
              label="Group Description & Expectations"
              name="groupDescription"
              placeholder="Share what members will learn, collaborate on, and discuss in this room..."
              hint="Visible on the group card so mentees know if it fits their goals."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              required
            />
          </div>

          <div className="space-y-3 rounded-2xl border border-interlink-border/70 bg-interlink-app-bg/75 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-interlink-muted">
              Privacy &amp; Access
            </p>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-interlink-ink">
                  List in Discover Available Groups
                </p>
                <p className="text-[11px] text-interlink-muted">
                  Allow mentees to find and browse this cohort in the directory.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isDiscoverable}
                aria-label="List in Discover Available Groups"
                onClick={() => setIsDiscoverable((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-ring ${
                  isDiscoverable ? "bg-interlink-forest" : "bg-interlink-border"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    isDiscoverable ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="border-t border-interlink-border/50 pt-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-interlink-ink">
                  Require mentor approval to join
                </p>
                <p className="text-[11px] text-interlink-muted">
                  Review and approve directory join requests before mentees enter.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={requireApproval}
                aria-label="Require mentor approval to join from directory"
                onClick={() => setRequireApproval((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-ring ${
                  requireApproval ? "bg-interlink-forest" : "bg-interlink-border"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    requireApproval ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2.5 border-t border-interlink-border/60 pt-4 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button type="submit" loading={creating} className="w-full sm:w-auto">
              Create Group Room
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
