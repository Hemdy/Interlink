import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import {
  getDb,
  mentorshipGroupMembers,
  mentorshipGroupMessages,
  mentorshipGroups,
  users,
} from "@interlink/database";
import type { MentorshipGroupSummary } from "@interlink/types";

export interface GroupMemberDetail {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  profileImage: string | null;
  role: "admin" | "member";
  status: "active" | "pending";
  joinedAt: string;
}

export interface GroupMessageDetail {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderImage: string | null;
  replyToMessageId: string | null;
  content: string;
  attachmentUrl: string | null;
  createdAt: string;
}

export function generateInviteCode(): string {
  return randomBytes(5).toString("hex").toUpperCase();
}

export function buildInstantGroupCallUrl(groupId: string): string {
  const token = randomBytes(4).toString("hex");
  return `https://meet.jit.si/interlink-circle-${groupId.slice(0, 8)}-${token}`;
}

export async function listMentorshipGroupsForUser(userId: string): Promise<{
  myGroups: MentorshipGroupSummary[];
  discoverableGroups: MentorshipGroupSummary[];
}> {
  const db = getDb();

  const [viewerMemberships, groupRows] = await Promise.all([
    db
      .select()
      .from(mentorshipGroupMembers)
      .where(eq(mentorshipGroupMembers.userId, userId)),
    db
      .select({
        id: mentorshipGroups.id,
        mentorId: mentorshipGroups.mentorId,
        mentorFirstName: users.firstName,
        mentorLastName: users.lastName,
        mentorImage: users.profileImage,
        name: mentorshipGroups.name,
        description: mentorshipGroups.description,
        topic: mentorshipGroups.topic,
        groupKind: mentorshipGroups.groupKind,
        isPaid: mentorshipGroups.isPaid,
        priceCents: mentorshipGroups.priceCents,
        currency: mentorshipGroups.currency,
        isPremiumOnly: mentorshipGroups.isPremiumOnly,
        inviteCode: mentorshipGroups.inviteCode,
        isDiscoverable: mentorshipGroups.isDiscoverable,
        requireApproval: mentorshipGroups.requireApproval,
        maxMembers: mentorshipGroups.maxMembers,
        activeCallRoomUrl: mentorshipGroups.activeCallRoomUrl,
        activeCallTitle: mentorshipGroups.activeCallTitle,
        activeCallScheduledFor: mentorshipGroups.activeCallScheduledFor,
        activeCallStartedAt: mentorshipGroups.activeCallStartedAt,
        updatedAt: mentorshipGroups.updatedAt,
      })
      .from(mentorshipGroups)
      .innerJoin(users, eq(mentorshipGroups.mentorId, users.id))
      .orderBy(desc(mentorshipGroups.updatedAt))
      .limit(80),
  ]);

  const membershipByGroupId = new Map(
    viewerMemberships.map((m) => [m.groupId, m]),
  );

  const relevantGroupIds = groupRows
    .filter(
      (g) =>
        g.mentorId === userId ||
        membershipByGroupId.has(g.id) ||
        g.isDiscoverable,
    )
    .map((g) => g.id);

  const memberCountRows =
    relevantGroupIds.length > 0
      ? await db
          .select({
            groupId: mentorshipGroupMembers.groupId,
            status: mentorshipGroupMembers.status,
          })
          .from(mentorshipGroupMembers)
          .where(inArray(mentorshipGroupMembers.groupId, relevantGroupIds))
      : [];

  const countsMap = new Map<string, { active: number; pending: number }>();
  for (const row of memberCountRows) {
    const cur = countsMap.get(row.groupId) ?? { active: 0, pending: 0 };
    if (row.status === "pending") cur.pending += 1;
    else cur.active += 1;
    countsMap.set(row.groupId, cur);
  }

  const myGroups: MentorshipGroupSummary[] = [];
  const discoverableGroups: MentorshipGroupSummary[] = [];

  for (const g of groupRows) {
    const membership = membershipByGroupId.get(g.id);
    const isAdmin = g.mentorId === userId;
    const isActiveOrPending = Boolean(membership);

    if (!isAdmin && !isActiveOrPending && !g.isDiscoverable) {
      continue;
    }

    const viewerRole: "admin" | "member" | null = isAdmin
      ? "admin"
      : membership
        ? (membership.role === "admin" ? "admin" : "member")
        : null;
    const viewerStatus: "active" | "pending" | null = isAdmin
      ? "active"
      : membership
        ? (membership.status === "pending" ? "pending" : "active")
        : null;

    const c = countsMap.get(g.id) ?? { active: 1, pending: 0 };
    const summary: MentorshipGroupSummary = {
      id: g.id,
      mentorId: g.mentorId,
      mentorName: `${g.mentorFirstName} ${g.mentorLastName}`.trim(),
      mentorImage: g.mentorImage,
      name: g.name,
      description: g.description,
      topic: g.topic,
      groupKind: g.groupKind === "cohort" ? "cohort" : "community",
      isPaid: g.isPaid,
      priceCents: g.priceCents,
      currency: g.currency,
      isPremiumOnly: g.isPremiumOnly,
      inviteCode: isAdmin || viewerStatus === "active" ? g.inviteCode : null,
      isDiscoverable: g.isDiscoverable,
      requireApproval: g.requireApproval,
      maxMembers: g.maxMembers,
      activeMemberCount: Math.max(1, c.active),
      pendingMemberCount: c.pending,
      viewerRole,
      viewerStatus,
      activeCallRoomUrl:
        isAdmin || viewerStatus === "active" ? g.activeCallRoomUrl : null,
      activeCallTitle: g.activeCallTitle,
      activeCallScheduledFor: g.activeCallScheduledFor
        ? g.activeCallScheduledFor.toISOString()
        : null,
      activeCallStartedAt: g.activeCallStartedAt
        ? g.activeCallStartedAt.toISOString()
        : null,
      updatedAt: g.updatedAt.toISOString(),
    };

    if (isAdmin || viewerStatus === "active" || viewerStatus === "pending") {
      myGroups.push(summary);
    } else {
      discoverableGroups.push(summary);
    }
  }

  return { myGroups, discoverableGroups };
}

export async function getMentorshipGroupDetail(
  groupId: string,
  viewerUserId: string,
): Promise<{
  group: MentorshipGroupSummary;
  members: GroupMemberDetail[];
  messages: GroupMessageDetail[];
} | null> {
  const db = getDb();

  const [row] = await db
    .select({
      id: mentorshipGroups.id,
      mentorId: mentorshipGroups.mentorId,
      mentorFirstName: users.firstName,
      mentorLastName: users.lastName,
      mentorImage: users.profileImage,
      name: mentorshipGroups.name,
      description: mentorshipGroups.description,
      topic: mentorshipGroups.topic,
      groupKind: mentorshipGroups.groupKind,
      isPaid: mentorshipGroups.isPaid,
      priceCents: mentorshipGroups.priceCents,
      currency: mentorshipGroups.currency,
      isPremiumOnly: mentorshipGroups.isPremiumOnly,
      inviteCode: mentorshipGroups.inviteCode,
      isDiscoverable: mentorshipGroups.isDiscoverable,
      requireApproval: mentorshipGroups.requireApproval,
      maxMembers: mentorshipGroups.maxMembers,
      activeCallRoomUrl: mentorshipGroups.activeCallRoomUrl,
      activeCallTitle: mentorshipGroups.activeCallTitle,
      activeCallScheduledFor: mentorshipGroups.activeCallScheduledFor,
      activeCallStartedAt: mentorshipGroups.activeCallStartedAt,
      updatedAt: mentorshipGroups.updatedAt,
    })
    .from(mentorshipGroups)
    .innerJoin(users, eq(mentorshipGroups.mentorId, users.id))
    .where(eq(mentorshipGroups.id, groupId))
    .limit(1);

  if (!row) return null;

  const allMemberRows = await db
    .select({
      id: mentorshipGroupMembers.id,
      userId: mentorshipGroupMembers.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      profileImage: users.profileImage,
      role: mentorshipGroupMembers.role,
      status: mentorshipGroupMembers.status,
      joinedAt: mentorshipGroupMembers.joinedAt,
    })
    .from(mentorshipGroupMembers)
    .innerJoin(users, eq(mentorshipGroupMembers.userId, users.id))
    .where(eq(mentorshipGroupMembers.groupId, groupId))
    .orderBy(asc(mentorshipGroupMembers.joinedAt));

  const viewerMembership = allMemberRows.find((m) => m.userId === viewerUserId);
  const isAdmin = row.mentorId === viewerUserId;
  const isActiveMember = isAdmin || viewerMembership?.status === "active";

  if (!isAdmin && !viewerMembership && !row.isDiscoverable) {
    return null;
  }

  const visibleMembers = isAdmin
    ? allMemberRows
    : isActiveMember
      ? allMemberRows.filter((m) => m.status === "active")
      : [];

  const msgRows = isActiveMember
    ? await db
        .select({
          id: mentorshipGroupMessages.id,
          groupId: mentorshipGroupMessages.groupId,
          senderId: mentorshipGroupMessages.senderId,
          senderFirstName: users.firstName,
          senderLastName: users.lastName,
          senderImage: users.profileImage,
          replyToMessageId: mentorshipGroupMessages.replyToMessageId,
          content: mentorshipGroupMessages.content,
          attachmentUrl: mentorshipGroupMessages.attachmentUrl,
          createdAt: mentorshipGroupMessages.createdAt,
        })
        .from(mentorshipGroupMessages)
        .innerJoin(users, eq(mentorshipGroupMessages.senderId, users.id))
        .where(eq(mentorshipGroupMessages.groupId, groupId))
        .orderBy(asc(mentorshipGroupMessages.createdAt))
        .limit(200)
    : [];

  const activeCount = allMemberRows.filter((m) => m.status === "active").length;
  const pendingCount = allMemberRows.filter((m) => m.status === "pending").length;

  return {
    group: {
      id: row.id,
      mentorId: row.mentorId,
      mentorName: `${row.mentorFirstName} ${row.mentorLastName}`.trim(),
      mentorImage: row.mentorImage,
      name: row.name,
      description: row.description,
      topic: row.topic,
      groupKind: row.groupKind === "cohort" ? "cohort" : "community",
      isPaid: row.isPaid,
      priceCents: row.priceCents,
      currency: row.currency,
      isPremiumOnly: row.isPremiumOnly,
      inviteCode: isActiveMember ? row.inviteCode : null,
      isDiscoverable: row.isDiscoverable,
      requireApproval: row.requireApproval,
      maxMembers: row.maxMembers,
      activeMemberCount: Math.max(1, activeCount),
      pendingMemberCount: pendingCount,
      viewerRole: isAdmin ? "admin" : viewerMembership ? "member" : null,
      viewerStatus: isAdmin
        ? "active"
        : viewerMembership
          ? (viewerMembership.status === "pending" ? "pending" : "active")
          : null,
      activeCallRoomUrl: isActiveMember ? row.activeCallRoomUrl : null,
      activeCallTitle: row.activeCallTitle,
      activeCallScheduledFor: row.activeCallScheduledFor
        ? row.activeCallScheduledFor.toISOString()
        : null,
      activeCallStartedAt: row.activeCallStartedAt
        ? row.activeCallStartedAt.toISOString()
        : null,
      updatedAt: row.updatedAt.toISOString(),
    },
    members: visibleMembers.map((m) => ({
      id: m.id,
      userId: m.userId,
      firstName: m.firstName,
      lastName: m.lastName,
      profileImage: m.profileImage,
      role: m.role === "admin" ? "admin" : "member",
      status: m.status === "pending" ? "pending" : "active",
      joinedAt: m.joinedAt.toISOString(),
    })),
    messages: msgRows.map((m) => ({
      id: m.id,
      groupId: m.groupId,
      senderId: m.senderId,
      senderName: `${m.senderFirstName} ${m.senderLastName}`.trim(),
      senderImage: m.senderImage,
      replyToMessageId: m.replyToMessageId ?? null,
      content: m.content,
      attachmentUrl: m.attachmentUrl,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function getActiveGroupRecipientIds(
  groupId: string,
  excludeUserId?: string,
): Promise<string[]> {
  const rows = await getDb()
    .select({ userId: mentorshipGroupMembers.userId })
    .from(mentorshipGroupMembers)
    .where(
      and(
        eq(mentorshipGroupMembers.groupId, groupId),
        eq(mentorshipGroupMembers.status, "active"),
      ),
    );
  return rows
    .map((r) => r.userId)
    .filter((id) => !excludeUserId || id !== excludeUserId);
}

export async function getGroupPreviewByInviteCode(
  inviteCode: string,
  viewerUserId: string,
) {
  const db = getDb();
  const [group] = await db
    .select({
      id: mentorshipGroups.id,
      mentorId: mentorshipGroups.mentorId,
      mentorFirstName: users.firstName,
      mentorLastName: users.lastName,
      mentorImage: users.profileImage,
      name: mentorshipGroups.name,
      description: mentorshipGroups.description,
      topic: mentorshipGroups.topic,
      maxMembers: mentorshipGroups.maxMembers,
    })
    .from(mentorshipGroups)
    .innerJoin(users, eq(mentorshipGroups.mentorId, users.id))
    .where(eq(mentorshipGroups.inviteCode, inviteCode.trim().toUpperCase()))
    .limit(1);

  if (!group) return null;

  const [existingMember, allActive] = await Promise.all([
    db
      .select()
      .from(mentorshipGroupMembers)
      .where(
        and(
          eq(mentorshipGroupMembers.groupId, group.id),
          eq(mentorshipGroupMembers.userId, viewerUserId),
        ),
      )
      .limit(1)
      .then((r) => r[0] ?? null),
    db
      .select({ id: mentorshipGroupMembers.id })
      .from(mentorshipGroupMembers)
      .where(
        or(
          and(
            eq(mentorshipGroupMembers.groupId, group.id),
            eq(mentorshipGroupMembers.status, "active"),
          ),
        ),
      ),
  ]);

  return {
    ...group,
    mentorName: `${group.mentorFirstName} ${group.mentorLastName}`.trim(),
    activeMemberCount: Math.max(1, allActive.length),
    alreadyMember: existingMember?.status === "active" || group.mentorId === viewerUserId,
    isPending: existingMember?.status === "pending",
  };
}
