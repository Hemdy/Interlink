"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@interlink/utils";
import type { MentorshipGroupSummary } from "@interlink/types";
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Link2,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  Video,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { ConversationChatPanel, type ChatMessageItem } from "@/features/messaging/ui/ConversationChatPanel";
import {
  createTempMessageId,
  markOptimisticMessageFailed,
  reconcileConfirmedMessage,
  reconcileRealtimeMessage,
} from "@/features/messaging/ui/messageStateHelpers";
import { useRealtimeSubscription } from "@/features/realtime/RealtimeProvider";
import type {
  GroupMemberDetail,
  GroupMessageDetail,
} from "@/features/groups/infrastructure/groupQueries";

export function GroupRoomClient({
  currentUser,
  initialGroup,
  initialMembers,
  initialMessages,
}: {
  currentUser: {
    id: string;
    firstName: string;
    lastName: string;
    profileImage?: string | null;
  };
  initialGroup: MentorshipGroupSummary;
  initialMembers: GroupMemberDetail[];
  initialMessages: GroupMessageDetail[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [group, setGroup] = useState<MentorshipGroupSummary>(initialGroup);
  const [members, setMembers] = useState<GroupMemberDetail[]>(initialMembers);
  const [messages, setMessages] = useState<GroupMessageDetail[]>(initialMessages);

  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [callMode, setCallMode] = useState<"start" | "schedule">("start");
  const [callTitle, setCallTitle] = useState(`${initialGroup.name} Live Session`);
  const [callRoomUrl, setCallRoomUrl] = useState("");
  const [callScheduledFor, setCallScheduledFor] = useState("");
  const [savingCall, setSavingCall] = useState(false);

  const [copiedInvite, setCopiedInvite] = useState(false);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);
  const [editName, setEditName] = useState(initialGroup.name);
  const [editDescription, setEditDescription] = useState(initialGroup.description);
  const [editDiscoverable, setEditDiscoverable] = useState(initialGroup.isDiscoverable);
  const [editApproval, setEditApproval] = useState(initialGroup.requireApproval);
  const [savingSettings, setSavingSettings] = useState(false);
  const [joiningNow, setJoiningNow] = useState(false);

  const isAdmin = group.viewerRole === "admin" || group.mentorId === currentUser.id;
  const isActiveMember = isAdmin || group.viewerStatus === "active";
  const pendingMembers = members.filter((m) => m.status === "pending");
  const activeMembers = members.filter((m) => m.status === "active");

  const senderMetaMap = new Map(
    members.map((m) => [
      m.userId,
      { name: `${m.firstName} ${m.lastName}`.trim(), image: m.profileImage },
    ]),
  );

  // Real-time event-driven group messages & room updates via SSE (zero periodic polling)
  useRealtimeSubscription((event) => {
    if (!isActiveMember) return;
    if (event.type === "realtime:ready") {
      void refreshRoom();
      return;
    }
    if (event.type === "group:message" && event.groupId === group.id) {
      setMessages((prev) =>
        reconcileRealtimeMessage(prev, event.message, currentUser.id),
      );
      return;
    }
    if (event.type === "group:updated" && event.groupId === group.id) {
      void refreshRoom();
    }
  });

  useEffect(() => {
    if (!isActiveMember) return;
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshRoom();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [group.id, isActiveMember]);

  async function refreshRoom() {
    try {
      const res = await fetch(`/api/v1/groups/${group.id}`, { cache: "no-store" });
      const json = (await res.json()) as {
        data?: {
          group: MentorshipGroupSummary;
          members: GroupMemberDetail[];
          messages: GroupMessageDetail[];
        };
      };
      if (res.ok && json.data) {
        setGroup(json.data.group);
        setMembers(json.data.members);
        setMessages(json.data.messages);
      }
    } catch {
      // Ignore refresh failure
    }
  }

  type GroupMessageStateItem = GroupMessageDetail & {
    deliveryStatus?: "sending" | "sent" | "failed";
  };

  async function handleSendMessage(
    content: string,
    attachmentUrl?: string | null,
    replyToMessageId?: string | null,
    replacingId?: string,
  ): Promise<boolean> {
    const tempId = createTempMessageId();
    const optimistic: GroupMessageStateItem = {
      id: tempId,
      groupId: group.id,
      senderId: currentUser.id,
      senderName: `${currentUser.firstName} ${currentUser.lastName}`.trim(),
      senderImage: currentUser.profileImage ?? null,
      replyToMessageId: replyToMessageId ?? null,
      content,
      attachmentUrl: attachmentUrl ?? null,
      createdAt: new Date().toISOString(),
      deliveryStatus: "sending",
    };
    setMessages((prev) =>
      replacingId
        ? prev.map((m) => (m.id === replacingId ? optimistic : m))
        : [...prev, optimistic],
    );

    try {
      const res = await fetch(`/api/v1/groups/${group.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          ...(attachmentUrl ? { attachmentUrl } : {}),
          ...(replyToMessageId ? { replyToMessageId } : {}),
        }),
      });
      const json = (await res.json()) as {
        data?: { message: GroupMessageDetail };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.message) {
        setMessages((prev) => markOptimisticMessageFailed(prev, tempId));
        pushToast({ kind: "error", title: json.error?.message ?? "Unable to send message" });
        return false;
      }
      setMessages((prev) =>
        reconcileConfirmedMessage(prev, tempId, json.data!.message),
      );
      return true;
    } catch {
      setMessages((prev) => markOptimisticMessageFailed(prev, tempId));
      pushToast({ kind: "error", title: "Network error sending message" });
      return false;
    }
  }

  function handleDismissFailedMessage(failedId: string) {
    setMessages((prev) => prev.filter((m) => m.id !== failedId));
  }

  async function handleCopyInviteLink() {
    if (!group.inviteCode) return;
    const url = `${window.location.origin}/groups/join/${group.inviteCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      pushToast({ kind: "success", title: "Group invite link copied!" });
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      pushToast({ kind: "info", title: `Invite code: ${group.inviteCode}` });
    }
  }

  async function handleRegenerateInvite() {
    if (!isAdmin) return;
    setRegeneratingInvite(true);
    try {
      const res = await fetch(`/api/v1/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerateInvite: true }),
      });
      if (res.ok) {
        await refreshRoom();
        pushToast({ kind: "success", title: "Generated a fresh invite link" });
      }
    } finally {
      setRegeneratingInvite(false);
    }
  }

  async function handleCallSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingCall(true);
    try {
      const res = await fetch(`/api/v1/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callAction: callMode,
          callTitle: callTitle.trim() || `${group.name} Call`,
          ...(callRoomUrl.trim() ? { callRoomUrl: callRoomUrl.trim() } : {}),
          ...(callMode === "schedule" && callScheduledFor
            ? { callScheduledFor: new Date(callScheduledFor).toISOString() }
            : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        pushToast({ kind: "error", title: json.error?.message ?? "Unable to update call" });
        return;
      }
      await refreshRoom();
      setCallModalOpen(false);
      pushToast({
        kind: "success",
        title: callMode === "start" ? "Group call started & members notified!" : "Group call scheduled!",
      });
    } finally {
      setSavingCall(false);
    }
  }

  async function handleEndCall() {
    if (!isAdmin) return;
    const res = await fetch(`/api/v1/groups/${group.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callAction: "end" }),
    });
    if (res.ok) {
      await refreshRoom();
      pushToast({ kind: "info", title: "Group call ended" });
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/v1/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
          isDiscoverable: editDiscoverable,
          requireApproval: editApproval,
        }),
      });
      if (res.ok) {
        await refreshRoom();
        pushToast({ kind: "success", title: "Group settings updated" });
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAcceptMember(memberId: string) {
    const res = await fetch(`/api/v1/groups/${group.id}/members/${memberId}`, {
      method: "PATCH",
    });
    if (res.ok) {
      await refreshRoom();
      pushToast({ kind: "success", title: "Member accepted into room" });
    }
  }

  async function handleRemoveOrLeave(memberId: string, isSelf: boolean) {
    const res = await fetch(`/api/v1/groups/${group.id}/members/${memberId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      if (isSelf) {
        pushToast({ kind: "info", title: `Left ${group.name}` });
        router.push("/groups");
        return;
      }
      await refreshRoom();
      pushToast({ kind: "info", title: "Member removed from group" });
    }
  }

  async function handleJoinFromPreview() {
    setJoiningNow(true);
    try {
      const res = await fetch(`/api/v1/groups/${group.id}/members`, { method: "POST" });
      if (res.ok) {
        await refreshRoom();
        pushToast({ kind: "success", title: "Joined mentorship group!" });
      }
    } finally {
      setJoiningNow(false);
    }
  }

  const chatMessages: ChatMessageItem[] = messages.map((m) => ({
    id: m.id,
    senderId: m.senderId,
    replyToMessageId: m.replyToMessageId,
    content: m.content,
    attachmentUrl: m.attachmentUrl,
    createdAt: m.createdAt,
    deliveryStatus: (m as GroupMessageStateItem).deliveryStatus,
  }));

  if (!isActiveMember) {
    return (
      <div className="mx-auto max-w-xl space-y-5 py-6">
        <Link
          href="/groups"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-interlink-forest hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Groups
        </Link>
        <Card elevated className="p-6 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-interlink-forest/12 text-interlink-forest">
            <Users className="h-7 w-7" aria-hidden="true" />
          </div>
          <div>
            <Badge tone="forest">{group.topic}</Badge>
            <h1 className="mt-2 font-display text-2xl font-semibold text-interlink-ink">
              {group.name}
            </h1>
            <p className="mt-1 text-xs text-interlink-muted">
              Led by {group.mentorName} &middot; {group.activeMemberCount}/{group.maxMembers} members
            </p>
            <p className="mt-3 text-sm leading-relaxed text-interlink-muted">
              {group.description}
            </p>
          </div>
          {group.viewerStatus === "pending" ? (
            <Badge tone="warning" className="mx-auto">
              Join request pending mentor approval
            </Badge>
          ) : (
            <Button type="button" loading={joiningNow} onClick={() => void handleJoinFromPreview()}>
              {group.requireApproval ? "Request to Join Group" : "Join Group Room"}
            </Button>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col space-y-4">
      {/* Group Room Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-interlink-surface p-3.5 shadow-subtle sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/groups"
            aria-label="Back to groups"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-interlink-app-bg text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-base font-semibold text-interlink-ink sm:text-lg">
                {group.name}
              </h1>
              <Badge tone="forest" className="shrink-0">
                {group.topic}
              </Badge>
              {isAdmin && (
                <span className="hidden items-center gap-1 rounded-full bg-interlink-forest/12 px-2 py-0.5 text-[10px] font-semibold text-interlink-forest sm:inline-flex">
                  <ShieldCheck className="h-3 w-3" /> Admin
                </span>
              )}
            </div>
            <p className="text-[11px] text-interlink-muted">
              {activeMembers.length} active member{activeMembers.length === 1 ? "" : "s"}
              {isAdmin && pendingMembers.length > 0 ? ` · ${pendingMembers.length} pending` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {group.inviteCode && (
            <button
              type="button"
              onClick={() => void handleCopyInviteLink()}
              className="inline-flex items-center gap-1.5 rounded-full bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest"
            >
              {copiedInvite ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Share Invite</span>
            </button>
          )}

          {isAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCallMode("start");
                setCallModalOpen(true);
              }}
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              {group.activeCallRoomUrl ? "Manage Call" : "Start Call"}
            </Button>
          )}

          <button
            type="button"
            onClick={() => setAdminDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-interlink-app-bg px-3 py-1.5 text-xs font-semibold text-interlink-ink transition-colors hover:bg-interlink-forest/10 hover:text-interlink-forest"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Members ({activeMembers.length})</span>
            {isAdmin && pendingMembers.length > 0 && (
              <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                {pendingMembers.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Active / Scheduled Group Call Banner */}
      {group.activeCallRoomUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-interlink-forest to-emerald-700 px-4 py-3 text-white shadow-card">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
              {group.activeCallStartedAt ? (
                <PhoneCall className="h-4 w-4 animate-pulse" aria-hidden="true" />
              ) : (
                <Calendar className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  {group.activeCallStartedAt ? "Live Group Call" : "Scheduled Group Call"}
                </span>
                {group.activeCallScheduledFor && !group.activeCallStartedAt && (
                  <span className="text-xs text-white/85">
                    {formatDateTime(group.activeCallScheduledFor)}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-sm font-semibold">
                {group.activeCallTitle || `${group.name} Call`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href={group.activeCallRoomUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-interlink-forest shadow-sm transition-transform hover:scale-[1.02]"
            >
              Join Call <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            {isAdmin && (
              <button
                type="button"
                onClick={() => void handleEndCall()}
                aria-label="End group call"
                className="inline-flex items-center gap-1 rounded-full bg-black/25 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-black/40"
              >
                <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" /> End
              </button>
            )}
          </div>
        </div>
      )}

      {/* Group Conversation Stream (reuses WhatsApp Highlight & Reply ConversationChatPanel) */}
      <div className="min-h-0 flex-1">
        <ConversationChatPanel
          conversationId={group.id}
          currentUser={currentUser}
          partner={{
            id: group.mentorId,
            firstName: group.name,
            lastName: "",
            profileImage: group.mentorImage,
          }}
          mentorshipId={group.id}
          mentorshipStatus="active"
          enableDirectCalls={false}
          messages={chatMessages}
          onSendMessage={handleSendMessage}
          onRetryMessage={(failedMsg) =>
            handleSendMessage(
              failedMsg.content,
              failedMsg.attachmentUrl,
              failedMsg.replyToMessageId ?? null,
              failedMsg.id,
            )
          }
          onDismissFailedMessage={handleDismissFailedMessage}
          className="h-[calc(100dvh-230px)] min-h-[420px] lg:h-[calc(100vh-14rem)]"
        />
      </div>

      {/* Hidden/Accessible Sender Legend Strip for multi-member context */}
      {senderMetaMap.size > 0 && messages.length > 0 && (
        <p className="px-1 text-[11px] text-interlink-muted">
          Participants in conversation:{" "}
          {Array.from(new Set(messages.map((m) => m.senderName))).slice(0, 6).join(", ")}
        </p>
      )}

      {/* Mentor Call Initiation / Scheduling Modal */}
      <Modal
        open={callModalOpen}
        onClose={() => setCallModalOpen(false)}
        title="Initiate or Schedule Group Call"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCallSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-interlink-app-bg p-1">
            {(["start", "schedule"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCallMode(m)}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  callMode === m
                    ? "bg-interlink-forest text-white shadow-subtle"
                    : "text-interlink-muted hover:text-interlink-ink"
                }`}
              >
                {m === "start" ? "Start Instant Call" : "Schedule Later"}
              </button>
            ))}
          </div>

          <Input
            label="Call Topic / Title"
            value={callTitle}
            onChange={(e) => setCallTitle(e.target.value)}
            required
          />

          {callMode === "schedule" && (
            <Input
              label="Date & Time"
              type="datetime-local"
              value={callScheduledFor}
              onChange={(e) => setCallScheduledFor(e.target.value)}
              required
            />
          )}

          <Input
            label="Custom Call URL (Optional)"
            placeholder="Leave blank to auto-create an instant Jitsi room"
            value={callRoomUrl}
            onChange={(e) => setCallRoomUrl(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCallModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingCall}>
              <Video className="h-3.5 w-3.5" aria-hidden="true" />
              {callMode === "start" ? "Start Call Now" : "Schedule Call"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Group Admin, Invite & Members Drawer Modal */}
      <Modal
        open={adminDrawerOpen}
        onClose={() => setAdminDrawerOpen(false)}
        title="Group Room Members & Administration"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          {/* Invite Link Card */}
          {group.inviteCode && (
            <div className="rounded-2xl bg-interlink-app-bg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-interlink-ink">
                  Unique Group Invitation Link
                </p>
                <Badge tone="forest">{group.inviteCode}</Badge>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-xl bg-interlink-surface px-3 py-2 text-[11px] text-interlink-muted">
                  /groups/join/{group.inviteCode}
                </code>
                <Button type="button" size="sm" onClick={() => void handleCopyInviteLink()}>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </Button>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={regeneratingInvite}
                  onClick={() => void handleRegenerateInvite()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-interlink-forest hover:underline"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Regenerate invite link
                </button>
              )}
            </div>
          )}

          {/* Pending Requests (Mentor Admin Only) */}
          {isAdmin && pendingMembers.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-interlink-ink">
                Pending Join Requests ({pendingMembers.length})
              </p>
              <div className="space-y-2">
                {pendingMembers.map((pm) => (
                  <div
                    key={pm.id}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-amber-500/10 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        src={pm.profileImage}
                        firstName={pm.firstName}
                        lastName={pm.lastName}
                        size="xs"
                      />
                      <span className="truncate text-xs font-semibold text-interlink-ink">
                        {pm.firstName} {pm.lastName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleAcceptMember(pm.id)}
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Accept
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleRemoveOrLeave(pm.id, false)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Members List */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-interlink-ink">
              Active Members ({activeMembers.length})
            </p>
            <div className="space-y-2">
              {activeMembers.map((m) => {
                const isMemberAdmin = m.role === "admin" || m.userId === group.mentorId;
                const isViewer = m.userId === currentUser.id;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-interlink-app-bg px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        src={m.profileImage}
                        firstName={m.firstName}
                        lastName={m.lastName}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-interlink-ink">
                          {m.firstName} {m.lastName} {isViewer ? "(You)" : ""}
                        </p>
                        <p className="text-[10px] text-interlink-muted">
                          {isMemberAdmin ? "Group Mentor Admin" : "Member"}
                        </p>
                      </div>
                    </div>

                    {isAdmin && !isMemberAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveOrLeave(m.id, false)}
                        aria-label={`Remove ${m.firstName}`}
                        className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                      >
                        <UserMinus className="h-3 w-3" aria-hidden="true" /> Remove
                      </button>
                    )}

                    {!isAdmin && isViewer && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveOrLeave(m.id, true)}
                        className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                      >
                        Leave Group
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mentor Group Settings Editor */}
          {isAdmin && (
            <form
              onSubmit={handleSaveSettings}
              className="space-y-3 border-t border-interlink-border pt-4"
            >
              <p className="text-xs font-semibold text-interlink-ink">
                Group Room Settings
              </p>
              <Input
                label="Group Name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
              <Textarea
                label="Description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={2}
                required
              />
              <div className="space-y-2 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Listed in Discover Groups</span>
                  <input
                    type="checkbox"
                    checked={editDiscoverable}
                    onChange={(e) => setEditDiscoverable(e.target.checked)}
                    className="h-4 w-4 accent-interlink-forest"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Require admin approval from directory</span>
                  <input
                    type="checkbox"
                    checked={editApproval}
                    onChange={(e) => setEditApproval(e.target.checked)}
                    className="h-4 w-4 accent-interlink-forest"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={savingSettings}>
                  Save Group Settings
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}
