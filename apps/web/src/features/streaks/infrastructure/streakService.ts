import { and, desc, eq, inArray, or } from "drizzle-orm";
import {
  getDb,
  mentorAvailability,
  mentorships,
  notificationPreferences,
  partnershipStreaks,
  partnershipWeekProgress,
  streakAchievements,
  streakActivities,
  streakNotificationDispatches,
  streakNotificationSettings,
  userStreaks,
  users,
} from "@interlink/database";
import {
  INDIVIDUAL_STREAK_MILESTONES,
  PARTNERSHIP_MENTEE_ACTIVITY_TYPES,
  PARTNERSHIP_MENTOR_ACTIVITY_TYPES,
  PARTNERSHIP_STREAK_MILESTONES,
  type IndividualStreakActivityType,
  type IndividualStreakSummary,
  type NotificationType,
  type PartnershipMenteeActivityType,
  type PartnershipMentorActivityType,
  type PartnershipStreakActivityType,
  type PartnershipStreakSummary,
  type StreakAchievementItem,
  type StreakActivityItem,
  type StreakCalendarDay,
  type StreakDashboardSummary,
  type StreakDetailsPayload,
  type StreakMilestoneDefinition,
  type StreakNotificationSettingsItem,
} from "@interlink/types";
import { createNotification } from "@/lib/notifications/service";
import {
  addDaysToDateKey,
  buildIndividualSummaryPayload,
  enumerateWeekStarts,
  evaluateIndividualStreak,
  evaluatePartnershipStreak,
  formatStreakActivityLabel,
  getLocalDateKey,
  getLocalHour,
  getLocalWeekStartDateKey,
  getLocalWeekdayMon0,
  getUnlockedMilestones,
  normalizeTimezone,
  pickFeaturedPartnership,
} from "@/features/streaks/domain/streakEngine";

const MENTOR_ACTIVITY_SET = new Set<string>(PARTNERSHIP_MENTOR_ACTIVITY_TYPES);
const MENTEE_ACTIVITY_SET = new Set<string>(PARTNERSHIP_MENTEE_ACTIVITY_TYPES);

async function dispatchDeduplicatedNotification(params: {
  dedupeKey: string;
  userId: string;
  mentorshipId?: string | null;
  notificationType: NotificationType;
  periodKey: string;
  title: string;
  message: string;
  actionUrl: string;
  relatedEntityId?: string | null;
}): Promise<boolean> {
  const db = getDb();
  const inserted = await db
    .insert(streakNotificationDispatches)
    .values({
      dedupeKey: params.dedupeKey,
      userId: params.userId,
      mentorshipId: params.mentorshipId ?? null,
      notificationType: params.notificationType,
      periodKey: params.periodKey,
    })
    .onConflictDoNothing({ target: streakNotificationDispatches.dedupeKey })
    .returning({ id: streakNotificationDispatches.id });

  if (inserted.length === 0) {
    return false;
  }

  await createNotification({
    userId: params.userId,
    type: params.notificationType,
    title: params.title,
    message: params.message,
    relatedEntityId: params.relatedEntityId ?? params.mentorshipId ?? null,
    actionUrl: params.actionUrl,
    dedupeKeyBase: params.dedupeKey,
  });

  return true;
}

export async function getOrCreateStreakSettings(userId: string): Promise<StreakNotificationSettingsItem> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(streakNotificationSettings)
    .where(eq(streakNotificationSettings.userId, userId))
    .limit(1);

  if (existing) {
    return {
      timezone: normalizeTimezone(existing.timezone),
      individualRemindersEnabled: existing.individualRemindersEnabled,
      individualAtRiskEnabled: existing.individualAtRiskEnabled,
      individualMilestoneEnabled: existing.individualMilestoneEnabled,
      partnershipRemindersEnabled: existing.partnershipRemindersEnabled,
      partnershipAtRiskEnabled: existing.partnershipAtRiskEnabled,
      partnershipCompletedEnabled: existing.partnershipCompletedEnabled,
      partnershipMilestoneEnabled: existing.partnershipMilestoneEnabled,
      reminderHourLocal: existing.reminderHourLocal,
    };
  }

  const [avail] = await db
    .select({ timezone: mentorAvailability.timezone })
    .from(mentorAvailability)
    .where(eq(mentorAvailability.mentorId, userId))
    .limit(1);

  const defaultTz = normalizeTimezone(avail?.timezone ?? "UTC");

  await db
    .insert(streakNotificationSettings)
    .values({
      userId,
      timezone: defaultTz,
    })
    .onConflictDoNothing({ target: streakNotificationSettings.userId });

  const [created] = await db
    .select()
    .from(streakNotificationSettings)
    .where(eq(streakNotificationSettings.userId, userId))
    .limit(1);

  return {
    timezone: normalizeTimezone(created?.timezone ?? defaultTz),
    individualRemindersEnabled: created?.individualRemindersEnabled ?? true,
    individualAtRiskEnabled: created?.individualAtRiskEnabled ?? true,
    individualMilestoneEnabled: created?.individualMilestoneEnabled ?? true,
    partnershipRemindersEnabled: created?.partnershipRemindersEnabled ?? true,
    partnershipAtRiskEnabled: created?.partnershipAtRiskEnabled ?? true,
    partnershipCompletedEnabled: created?.partnershipCompletedEnabled ?? true,
    partnershipMilestoneEnabled: created?.partnershipMilestoneEnabled ?? true,
    reminderHourLocal: created?.reminderHourLocal ?? 18,
  };
}

export async function ensureUserStreakRow(userId: string, preferredTz?: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(userStreaks)
    .where(eq(userStreaks.userId, userId))
    .limit(1);

  if (existing) return existing;

  const settings = await getOrCreateStreakSettings(userId);
  const tz = normalizeTimezone(preferredTz ?? settings.timezone);

  await db
    .insert(userStreaks)
    .values({ userId, timezone: tz })
    .onConflictDoNothing({ target: userStreaks.userId });

  const [row] = await db
    .select()
    .from(userStreaks)
    .where(eq(userStreaks.userId, userId))
    .limit(1);
  return row!;
}

export async function ensurePartnershipStreakRow(
  mentorshipId: string,
  preferredTz?: string,
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(partnershipStreaks)
    .where(eq(partnershipStreaks.mentorshipId, mentorshipId))
    .limit(1);

  if (existing) return existing;

  const [mentorship] = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.id, mentorshipId))
    .limit(1);

  if (!mentorship) return null;

  let tz = normalizeTimezone(preferredTz ?? mentorship.streakTimezone);
  if (tz === "UTC") {
    const [avail] = await db
      .select({ timezone: mentorAvailability.timezone })
      .from(mentorAvailability)
      .where(eq(mentorAvailability.mentorId, mentorship.mentorId))
      .limit(1);
    if (avail?.timezone) {
      tz = normalizeTimezone(avail.timezone);
      await db
        .update(mentorships)
        .set({ streakTimezone: tz })
        .where(eq(mentorships.id, mentorshipId));
    }
  }

  await db
    .insert(partnershipStreaks)
    .values({
      mentorshipId: mentorship.id,
      mentorId: mentorship.mentorId,
      menteeId: mentorship.menteeId,
      timezone: tz,
      pausedSince: mentorship.status === "paused" ? (mentorship.pausedAt ?? new Date()) : null,
    })
    .onConflictDoNothing({ target: partnershipStreaks.mentorshipId });

  const [createdRow] = await db
    .select()
    .from(partnershipStreaks)
    .where(eq(partnershipStreaks.mentorshipId, mentorshipId))
    .limit(1);

  return createdRow ?? null;
}

async function awardIndividualMilestones(params: {
  userId: string;
  currentStreak: number;
  longestStreak: number;
  settings: StreakNotificationSettingsItem;
}): Promise<StreakMilestoneDefinition[]> {
  const db = getDb();
  const maxEligible = Math.max(params.currentStreak, params.longestStreak);
  const eligible = getUnlockedMilestones(maxEligible, INDIVIDUAL_STREAK_MILESTONES);
  const newlyUnlocked: StreakMilestoneDefinition[] = [];

  for (const milestone of eligible) {
    const inserted = await db
      .insert(streakAchievements)
      .values({
        scope: "individual",
        userId: params.userId,
        mentorshipId: null,
        milestoneKey: milestone.key,
        title: milestone.title,
        threshold: milestone.threshold,
      })
      .onConflictDoNothing()
      .returning({ id: streakAchievements.id });

    if (inserted.length > 0) {
      newlyUnlocked.push(milestone);
      if (params.settings.individualMilestoneEnabled) {
        await dispatchDeduplicatedNotification({
          dedupeKey: `milestone:ind:${params.userId}:${milestone.key}`,
          userId: params.userId,
          notificationType: "streak_milestone_individual",
          periodKey: milestone.key,
          title: `Growth Milestone: ${milestone.title}`,
          message: `You reached a ${milestone.threshold}-day individual Growth Streak! ${milestone.description}`,
          actionUrl: "/streaks",
        }).catch(() => {});
      }
    }
  }

  return newlyUnlocked;
}

async function awardPartnershipMilestones(params: {
  mentorshipId: string;
  mentorId: string;
  menteeId: string;
  currentStreak: number;
  longestStreak: number;
}): Promise<StreakMilestoneDefinition[]> {
  const db = getDb();
  const maxEligible = Math.max(params.currentStreak, params.longestStreak);
  const eligible = getUnlockedMilestones(maxEligible, PARTNERSHIP_STREAK_MILESTONES);
  const newlyUnlocked: StreakMilestoneDefinition[] = [];

  const [mentorSettings, menteeSettings, participantUsers] = await Promise.all([
    getOrCreateStreakSettings(params.mentorId),
    getOrCreateStreakSettings(params.menteeId),
    db
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(inArray(users.id, [params.mentorId, params.menteeId])),
  ]);
  const nameMap = new Map(
    participantUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
  );

  for (const milestone of eligible) {
    let unlockedNow = false;
    for (const participantId of [params.mentorId, params.menteeId]) {
      const inserted = await db
        .insert(streakAchievements)
        .values({
          scope: "partnership",
          userId: participantId,
          mentorshipId: params.mentorshipId,
          milestoneKey: milestone.key,
          title: milestone.title,
          threshold: milestone.threshold,
        })
        .onConflictDoNothing()
        .returning({ id: streakAchievements.id });

      if (inserted.length > 0) {
        unlockedNow = true;
        const pSettings =
          participantId === params.mentorId ? mentorSettings : menteeSettings;
        const partnerName =
          nameMap.get(participantId === params.mentorId ? params.menteeId : params.mentorId) ??
          "your mentorship partner";

        if (pSettings.partnershipMilestoneEnabled) {
          await dispatchDeduplicatedNotification({
            dedupeKey: `milestone:part:${params.mentorshipId}:${participantId}:${milestone.key}`,
            userId: participantId,
            mentorshipId: params.mentorshipId,
            notificationType: "streak_milestone_partnership",
            periodKey: milestone.key,
            title: `Partnership Milestone: ${milestone.title}`,
            message: `You and ${partnerName} reached ${milestone.threshold} ${milestone.threshold === 1 ? "week" : "weeks"} on your shared Growth Streak!`,
            actionUrl: `/streaks?mentorshipId=${params.mentorshipId}`,
            relatedEntityId: params.mentorshipId,
          }).catch(() => {});
        }
      }
    }
    if (unlockedNow) {
      newlyUnlocked.push(milestone);
    }
  }

  return newlyUnlocked;
}

export async function recomputeAndPersistIndividualStreak(
  userId: string,
  referenceDate = new Date(),
) {
  const db = getDb();
  const row = await ensureUserStreakRow(userId);
  const settings = await getOrCreateStreakSettings(userId);
  const tz = normalizeTimezone(settings.timezone || row.timezone);

  const activityRows = await db
    .select({
      periodKey: streakActivities.periodKey,
      occurredAt: streakActivities.occurredAt,
    })
    .from(streakActivities)
    .where(and(eq(streakActivities.userId, userId), eq(streakActivities.scope, "individual")));

  const dateKeys = activityRows.map((a) => getLocalDateKey(a.occurredAt, tz));
  const evaluated = evaluateIndividualStreak({
    qualifiedDateKeys: dateKeys,
    storedLongestStreak: row.longestStreak,
    timeZone: tz,
    referenceDate,
  });

  const lastActivityAt =
    activityRows.length > 0
      ? new Date(Math.max(...activityRows.map((a) => a.occurredAt.getTime())))
      : row.lastActivityAt;

  await db
    .update(userStreaks)
    .set({
      timezone: tz,
      currentStreak: evaluated.currentStreak,
      longestStreak: evaluated.longestStreak,
      totalQualifiedDays: evaluated.totalQualifiedDays,
      lastQualifiedDate: evaluated.lastQualifiedDate,
      lastActivityAt: lastActivityAt ?? null,
      updatedAt: new Date(),
    })
    .where(eq(userStreaks.userId, userId));

  await awardIndividualMilestones({
    userId,
    currentStreak: evaluated.currentStreak,
    longestStreak: evaluated.longestStreak,
    settings,
  });

  const todayCount = dateKeys.filter((d) => d === evaluated.todayDateKey).length;
  return buildIndividualSummaryPayload(evaluated, tz, todayCount, lastActivityAt ?? null);
}

export async function recordIndividualQualifyingActivity(params: {
  userId: string;
  activityType: IndividualStreakActivityType;
  sourceEntityType: string;
  sourceEntityId?: string | null;
  idempotencyKey: string;
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
}): Promise<{ recorded: boolean; summary: IndividualStreakSummary }> {
  const db = getDb();
  const occurredAt = params.occurredAt ?? new Date();
  const settings = await getOrCreateStreakSettings(params.userId);
  const tz = normalizeTimezone(settings.timezone);
  const periodKey = getLocalDateKey(occurredAt, tz);

  await ensureUserStreakRow(params.userId, tz);

  const inserted = await db
    .insert(streakActivities)
    .values({
      scope: "individual",
      userId: params.userId,
      mentorshipId: null,
      participantRole: "self",
      activityType: params.activityType,
      sourceEntityType: params.sourceEntityType,
      sourceEntityId: params.sourceEntityId ?? null,
      idempotencyKey: params.idempotencyKey,
      periodKey,
      timezone: tz,
      occurredAt,
      metadata: params.metadata ?? null,
    })
    .onConflictDoNothing({ target: streakActivities.idempotencyKey })
    .returning({ id: streakActivities.id });

  const summary = await recomputeAndPersistIndividualStreak(params.userId, occurredAt);
  return { recorded: inserted.length > 0, summary };
}

export async function recomputeAndPersistPartnershipStreak(
  mentorshipId: string,
  referenceDate = new Date(),
) {
  const db = getDb();
  const [mentorship] = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.id, mentorshipId))
    .limit(1);

  if (!mentorship) return null;

  const streakRow = await ensurePartnershipStreakRow(mentorshipId);
  if (!streakRow) return null;

  const tz = normalizeTimezone(streakRow.timezone || mentorship.streakTimezone);
  const weekRows = await db
    .select()
    .from(partnershipWeekProgress)
    .where(eq(partnershipWeekProgress.mentorshipId, mentorshipId));

  const evaluated = evaluatePartnershipStreak({
    mentorshipStatus: mentorship.status,
    weekRecords: weekRows.map((w) => ({
      weekStartDate: w.weekStartDate,
      mentorQualified: w.mentorQualified,
      menteeQualified: w.menteeQualified,
      isPausedWeek: w.isPausedWeek,
      mentorFirstActivityAt: w.mentorFirstActivityAt,
      menteeFirstActivityAt: w.menteeFirstActivityAt,
      completedAt: w.completedAt,
    })),
    storedLongestStreak: streakRow.longestStreak,
    timeZone: tz,
    referenceDate,
  });

  await db
    .update(partnershipStreaks)
    .set({
      currentStreak: evaluated.currentStreak,
      longestStreak: evaluated.longestStreak,
      totalCompletedWeeks: evaluated.totalCompletedWeeks,
      lastCompletedWeekStart: evaluated.lastCompletedWeekStart,
      pausedSince:
        mentorship.status === "paused"
          ? (streakRow.pausedSince ?? mentorship.pausedAt ?? referenceDate)
          : null,
      updatedAt: new Date(),
    })
    .where(eq(partnershipStreaks.mentorshipId, mentorshipId));

  await awardPartnershipMilestones({
    mentorshipId,
    mentorId: mentorship.mentorId,
    menteeId: mentorship.menteeId,
    currentStreak: evaluated.currentStreak,
    longestStreak: evaluated.longestStreak,
  });

  return evaluated;
}

export async function recordPartnershipQualifyingActivity(params: {
  mentorshipId: string;
  actorUserId: string;
  activityType: PartnershipStreakActivityType;
  sourceEntityType: string;
  sourceEntityId?: string | null;
  idempotencyKey: string;
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
}): Promise<{ recorded: boolean; weekCompletedNow: boolean }> {
  const db = getDb();
  const occurredAt = params.occurredAt ?? new Date();

  const [mentorship] = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.id, params.mentorshipId))
    .limit(1);

  if (!mentorship || mentorship.status !== "active") {
    return { recorded: false, weekCompletedNow: false };
  }

  let participantRole: "mentor" | "mentee" | null = null;
  if (
    params.actorUserId === mentorship.mentorId &&
    MENTOR_ACTIVITY_SET.has(params.activityType)
  ) {
    participantRole = "mentor";
  } else if (
    params.actorUserId === mentorship.menteeId &&
    MENTEE_ACTIVITY_SET.has(params.activityType)
  ) {
    participantRole = "mentee";
  }

  if (!participantRole) {
    // Reject role mismatch so one participant cannot satisfy the other's requirement.
    return { recorded: false, weekCompletedNow: false };
  }

  const streakRow = await ensurePartnershipStreakRow(mentorship.id);
  const tz = normalizeTimezone(streakRow?.timezone ?? mentorship.streakTimezone);
  const weekStartDate = getLocalWeekStartDateKey(occurredAt, tz);

  const inserted = await db
    .insert(streakActivities)
    .values({
      scope: "partnership",
      userId: params.actorUserId,
      mentorshipId: mentorship.id,
      participantRole,
      activityType: params.activityType,
      sourceEntityType: params.sourceEntityType,
      sourceEntityId: params.sourceEntityId ?? null,
      idempotencyKey: params.idempotencyKey,
      periodKey: weekStartDate,
      timezone: tz,
      occurredAt,
      metadata: params.metadata ?? null,
    })
    .onConflictDoNothing({ target: streakActivities.idempotencyKey })
    .returning({ id: streakActivities.id });

  if (inserted.length === 0) {
    return { recorded: false, weekCompletedNow: false };
  }

  const [existingWeek] = await db
    .select()
    .from(partnershipWeekProgress)
    .where(
      and(
        eq(partnershipWeekProgress.mentorshipId, mentorship.id),
        eq(partnershipWeekProgress.weekStartDate, weekStartDate),
      ),
    )
    .limit(1);

  const wasAlreadyCompleted = Boolean(
    existingWeek?.mentorQualified && existingWeek?.menteeQualified,
  );
  const nextMentorQualified =
    Boolean(existingWeek?.mentorQualified) || participantRole === "mentor";
  const nextMenteeQualified =
    Boolean(existingWeek?.menteeQualified) || participantRole === "mentee";
  const nowCompleted = nextMentorQualified && nextMenteeQualified;
  const completedAt =
    existingWeek?.completedAt ?? (nowCompleted ? occurredAt : null);

  if (existingWeek) {
    await db
      .update(partnershipWeekProgress)
      .set({
        mentorQualified: nextMentorQualified,
        mentorFirstActivityAt:
          existingWeek.mentorFirstActivityAt ??
          (participantRole === "mentor" ? occurredAt : null),
        menteeQualified: nextMenteeQualified,
        menteeFirstActivityAt:
          existingWeek.menteeFirstActivityAt ??
          (participantRole === "mentee" ? occurredAt : null),
        isPausedWeek: false,
        completedAt,
        updatedAt: new Date(),
      })
      .where(eq(partnershipWeekProgress.id, existingWeek.id));
  } else {
    await db
      .insert(partnershipWeekProgress)
      .values({
        mentorshipId: mentorship.id,
        weekStartDate,
        mentorQualified: participantRole === "mentor",
        mentorFirstActivityAt: participantRole === "mentor" ? occurredAt : null,
        menteeQualified: participantRole === "mentee",
        menteeFirstActivityAt: participantRole === "mentee" ? occurredAt : null,
        isPausedWeek: false,
        completedAt,
      })
      .onConflictDoNothing();
  }

  await db
    .update(partnershipStreaks)
    .set({ lastActivityAt: occurredAt, updatedAt: new Date() })
    .where(eq(partnershipStreaks.mentorshipId, mentorship.id));

  const evaluated = await recomputeAndPersistPartnershipStreak(mentorship.id, occurredAt);
  const weekCompletedNow = !wasAlreadyCompleted && nowCompleted;

  if (weekCompletedNow && evaluated) {
    const [mentorSettings, menteeSettings, pairUsers] = await Promise.all([
      getOrCreateStreakSettings(mentorship.mentorId),
      getOrCreateStreakSettings(mentorship.menteeId),
      db
        .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(inArray(users.id, [mentorship.mentorId, mentorship.menteeId])),
    ]);
    const nameMap = new Map(
      pairUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
    );

    if (mentorSettings.partnershipCompletedEnabled) {
      await dispatchDeduplicatedNotification({
        dedupeKey: `week_done:${mentorship.id}:${mentorship.mentorId}:${weekStartDate}`,
        userId: mentorship.mentorId,
        mentorshipId: mentorship.id,
        notificationType: "streak_week_completed",
        periodKey: weekStartDate,
        title: "Weekly Partnership Streak Completed!",
        message: `You and ${nameMap.get(mentorship.menteeId) ?? "your mentee"} both contributed this week — your shared streak is now ${evaluated.currentStreak} ${evaluated.currentStreak === 1 ? "week" : "weeks"}.`,
        actionUrl: `/streaks?mentorshipId=${mentorship.id}`,
        relatedEntityId: mentorship.id,
      }).catch(() => {});
    }

    if (menteeSettings.partnershipCompletedEnabled) {
      await dispatchDeduplicatedNotification({
        dedupeKey: `week_done:${mentorship.id}:${mentorship.menteeId}:${weekStartDate}`,
        userId: mentorship.menteeId,
        mentorshipId: mentorship.id,
        notificationType: "streak_week_completed",
        periodKey: weekStartDate,
        title: "Weekly Partnership Streak Completed!",
        message: `You and ${nameMap.get(mentorship.mentorId) ?? "your mentor"} both contributed this week — your shared streak is now ${evaluated.currentStreak} ${evaluated.currentStreak === 1 ? "week" : "weeks"}.`,
        actionUrl: `/streaks?mentorshipId=${mentorship.id}`,
        relatedEntityId: mentorship.id,
      }).catch(() => {});
    }
  }

  return { recorded: true, weekCompletedNow };
}

export async function syncMentorshipLifecycleForStreaks(params: {
  mentorshipId: string;
  nextStatus: "active" | "paused" | "completed" | "terminated";
  at?: Date;
}) {
  const db = getDb();
  const at = params.at ?? new Date();
  const streakRow = await ensurePartnershipStreakRow(params.mentorshipId);
  if (!streakRow) return;

  const tz = normalizeTimezone(streakRow.timezone);
  const currentWeekStart = getLocalWeekStartDateKey(at, tz);

  if (params.nextStatus === "paused") {
    await db
      .update(mentorships)
      .set({ pausedAt: at })
      .where(eq(mentorships.id, params.mentorshipId));

    await db
      .update(partnershipStreaks)
      .set({ pausedSince: streakRow.pausedSince ?? at, updatedAt: at })
      .where(eq(partnershipStreaks.mentorshipId, params.mentorshipId));

    const [curWeek] = await db
      .select()
      .from(partnershipWeekProgress)
      .where(
        and(
          eq(partnershipWeekProgress.mentorshipId, params.mentorshipId),
          eq(partnershipWeekProgress.weekStartDate, currentWeekStart),
        ),
      )
      .limit(1);

    if (curWeek) {
      if (!(curWeek.mentorQualified && curWeek.menteeQualified)) {
        await db
          .update(partnershipWeekProgress)
          .set({ isPausedWeek: true, updatedAt: at })
          .where(eq(partnershipWeekProgress.id, curWeek.id));
      }
    } else {
      await db
        .insert(partnershipWeekProgress)
        .values({
          mentorshipId: params.mentorshipId,
          weekStartDate: currentWeekStart,
          isPausedWeek: true,
        })
        .onConflictDoNothing();
    }
  } else if (params.nextStatus === "active") {
    const pausedStartDate = streakRow.pausedSince;
    if (pausedStartDate) {
      const firstPausedWeek = getLocalWeekStartDateKey(pausedStartDate, tz);
      const weeksToMarkPaused = enumerateWeekStarts(firstPausedWeek, currentWeekStart);
      for (const weekStart of weeksToMarkPaused) {
        if (weekStart === currentWeekStart) {
          // Resumed week becomes active unless nothing was completed and it's strictly a prior week
          await db
            .update(partnershipWeekProgress)
            .set({ isPausedWeek: false, updatedAt: at })
            .where(
              and(
                eq(partnershipWeekProgress.mentorshipId, params.mentorshipId),
                eq(partnershipWeekProgress.weekStartDate, weekStart),
              ),
            );
          continue;
        }

        const [existing] = await db
          .select()
          .from(partnershipWeekProgress)
          .where(
            and(
              eq(partnershipWeekProgress.mentorshipId, params.mentorshipId),
              eq(partnershipWeekProgress.weekStartDate, weekStart),
            ),
          )
          .limit(1);

        if (existing) {
          if (!(existing.mentorQualified && existing.menteeQualified)) {
            await db
              .update(partnershipWeekProgress)
              .set({ isPausedWeek: true, updatedAt: at })
              .where(eq(partnershipWeekProgress.id, existing.id));
          }
        } else {
          await db
            .insert(partnershipWeekProgress)
            .values({
              mentorshipId: params.mentorshipId,
              weekStartDate: weekStart,
              isPausedWeek: true,
            })
            .onConflictDoNothing();
        }
      }
    }

    await db
      .update(mentorships)
      .set({ pausedAt: null })
      .where(eq(mentorships.id, params.mentorshipId));

    await db
      .update(partnershipStreaks)
      .set({ pausedSince: null, updatedAt: at })
      .where(eq(partnershipStreaks.mentorshipId, params.mentorshipId));
  } else {
    await db
      .update(partnershipStreaks)
      .set({ pausedSince: null, updatedAt: at })
      .where(eq(partnershipStreaks.mentorshipId, params.mentorshipId));
  }

  await recomputeAndPersistPartnershipStreak(params.mentorshipId, at);
}

/**
 * Helper to record both individual + partnership activities when a goal/milestone/progress
 * action occurs in a mentorship workspace.
 */
export async function trackMentorshipWorkspaceAction(params: {
  mentorshipId: string;
  actorUserId: string;
  action:
    | "progress_submitted"
    | "goal_completed"
    | "milestone_completed"
    | "evidence_submitted"
    | "mentor_feedback";
  entityType: string;
  entityId: string;
  occurredAt?: Date;
}) {
  const db = getDb();
  const [mentorship] = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.id, params.mentorshipId))
    .limit(1);

  if (!mentorship) return;
  const isMentor = params.actorUserId === mentorship.mentorId;
  const isMentee = params.actorUserId === mentorship.menteeId;
  if (!isMentor && !isMentee) return;

  const occurredAt = params.occurredAt ?? new Date();

  const individualTypeMap: Record<
    typeof params.action,
    IndividualStreakActivityType | null
  > = {
    progress_submitted: "progress_update_submitted",
    goal_completed: "personal_goal_completed",
    milestone_completed: "learning_task_completed",
    evidence_submitted: "learning_task_completed",
    mentor_feedback: isMentor ? "educational_activity_completed" : null,
  };

  const individualActivityType = individualTypeMap[params.action];
  if (individualActivityType) {
    await recordIndividualQualifyingActivity({
      userId: params.actorUserId,
      activityType: individualActivityType,
      sourceEntityType: params.entityType,
      sourceEntityId: params.entityId,
      idempotencyKey: `ind:${params.action}:${params.entityType}:${params.entityId}:${params.actorUserId}`,
      occurredAt,
      metadata: { mentorshipId: params.mentorshipId },
    }).catch((err) => console.error("[streaks] individual hook failed:", err));
  }

  if (mentorship.status !== "active") {
    return;
  }

  let partnerActivityType:
    | PartnershipMentorActivityType
    | PartnershipMenteeActivityType
    | null = null;

  if (isMentor) {
    if (params.action === "mentor_feedback") partnerActivityType = "assignment_feedback_provided";
    else if (params.action === "milestone_completed") partnerActivityType = "milestone_approved";
    else if (params.action === "goal_completed") partnerActivityType = "mentee_progress_reviewed";
    else if (params.action === "progress_submitted") partnerActivityType = "assignment_reviewed";
  } else if (isMentee) {
    if (params.action === "progress_submitted") partnerActivityType = "progress_update_submitted";
    else if (params.action === "milestone_completed") partnerActivityType = "milestone_completed";
    else if (params.action === "goal_completed") partnerActivityType = "milestone_completed";
    else if (params.action === "evidence_submitted") partnerActivityType = "assignment_submitted";
  }

  if (partnerActivityType) {
    await recordPartnershipQualifyingActivity({
      mentorshipId: params.mentorshipId,
      actorUserId: params.actorUserId,
      activityType: partnerActivityType,
      sourceEntityType: params.entityType,
      sourceEntityId: params.entityId,
      idempotencyKey: `part:${params.action}:${params.entityType}:${params.entityId}:${params.actorUserId}`,
      occurredAt,
    }).catch((err) => console.error("[streaks] partnership hook failed:", err));
  }
}

export async function trackSessionCompletionForStreaks(params: {
  mentorshipId: string;
  sessionId: string;
  actorUserId: string;
  attendanceStatus: string;
  occurredAt?: Date;
}) {
  const db = getDb();
  const [mentorship] = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.id, params.mentorshipId))
    .limit(1);

  if (!mentorship) return;
  const isMentor = params.actorUserId === mentorship.mentorId;
  const isMentee = params.actorUserId === mentorship.menteeId;
  if (!isMentor && !isMentee) return;
  if (params.attendanceStatus === "missed") return;

  const occurredAt = params.occurredAt ?? new Date();

  // Only credit the acting participant's side (never allow one participant to satisfy the other's weekly requirement).
  if (isMentor && params.attendanceStatus !== "mentee_only") {
    await recordIndividualQualifyingActivity({
      userId: mentorship.mentorId,
      activityType: "educational_activity_completed",
      sourceEntityType: "session",
      sourceEntityId: params.sessionId,
      idempotencyKey: `ind:session:${params.sessionId}:${mentorship.mentorId}`,
      occurredAt,
      metadata: { mentorshipId: mentorship.id },
    }).catch(() => {});

    if (mentorship.status === "active") {
      await recordPartnershipQualifyingActivity({
        mentorshipId: mentorship.id,
        actorUserId: mentorship.mentorId,
        activityType: "mentorship_session_completed",
        sourceEntityType: "session",
        sourceEntityId: params.sessionId,
        idempotencyKey: `part:session:${params.sessionId}:${mentorship.mentorId}`,
        occurredAt,
      }).catch(() => {});
    }
  }

  if (isMentee && params.attendanceStatus !== "mentor_only") {
    await recordIndividualQualifyingActivity({
      userId: mentorship.menteeId,
      activityType: "educational_activity_completed",
      sourceEntityType: "session",
      sourceEntityId: params.sessionId,
      idempotencyKey: `ind:session:${params.sessionId}:${mentorship.menteeId}`,
      occurredAt,
      metadata: { mentorshipId: mentorship.id },
    }).catch(() => {});

    if (mentorship.status === "active") {
      await recordPartnershipQualifyingActivity({
        mentorshipId: mentorship.id,
        actorUserId: mentorship.menteeId,
        activityType: "mentorship_session_attended",
        sourceEntityType: "session",
        sourceEntityId: params.sessionId,
        idempotencyKey: `part:session:${params.sessionId}:${mentorship.menteeId}`,
        occurredAt,
      }).catch(() => {});
    }
  }
}

export async function getPartnershipSummariesForUser(
  userId: string,
  referenceDate = new Date(),
): Promise<PartnershipStreakSummary[]> {
  const db = getDb();
  const userMentorships = await db
    .select()
    .from(mentorships)
    .where(or(eq(mentorships.mentorId, userId), eq(mentorships.menteeId, userId)))
    .orderBy(desc(mentorships.lastActivityAt));

  if (userMentorships.length === 0) return [];

  const mentorshipIds = userMentorships.map((m) => m.id);
  const partnerIds = Array.from(
    new Set(
      userMentorships.map((m) => (m.mentorId === userId ? m.menteeId : m.mentorId)),
    ),
  );

  // Ensure partnership_streaks rows exist lazily for any pre-existing mentorships
  await Promise.all(
    userMentorships.map((m) => ensurePartnershipStreakRow(m.id, m.streakTimezone)),
  );

  const [streakRows, weekRows, partnerRows] = await Promise.all([
    db
      .select()
      .from(partnershipStreaks)
      .where(inArray(partnershipStreaks.mentorshipId, mentorshipIds)),
    db
      .select()
      .from(partnershipWeekProgress)
      .where(inArray(partnershipWeekProgress.mentorshipId, mentorshipIds)),
    db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        profileImage: users.profileImage,
      })
      .from(users)
      .where(inArray(users.id, partnerIds)),
  ]);

  const streakByMentorship = new Map(streakRows.map((s) => [s.mentorshipId, s]));
  const partnerById = new Map(partnerRows.map((u) => [u.id, u]));
  const weeksByMentorship = new Map<string, typeof weekRows>();
  for (const w of weekRows) {
    const list = weeksByMentorship.get(w.mentorshipId) ?? [];
    list.push(w);
    weeksByMentorship.set(w.mentorshipId, list);
  }

  return userMentorships.map((m) => {
    const sr = streakByMentorship.get(m.id);
    const tz = normalizeTimezone(sr?.timezone ?? m.streakTimezone);
    const partnerId = m.mentorId === userId ? m.menteeId : m.mentorId;
    const partner = partnerById.get(partnerId);
    const partnerName = partner
      ? `${partner.firstName} ${partner.lastName}`.trim()
      : "Mentorship Partner";

    const evaluated = evaluatePartnershipStreak({
      mentorshipStatus: m.status,
      weekRecords: (weeksByMentorship.get(m.id) ?? []).map((w) => ({
        weekStartDate: w.weekStartDate,
        mentorQualified: w.mentorQualified,
        menteeQualified: w.menteeQualified,
        isPausedWeek: w.isPausedWeek,
        mentorFirstActivityAt: w.mentorFirstActivityAt,
        menteeFirstActivityAt: w.menteeFirstActivityAt,
        completedAt: w.completedAt,
      })),
      storedLongestStreak: sr?.longestStreak ?? 0,
      timeZone: tz,
      referenceDate,
    });

    return {
      mentorshipId: m.id,
      mentorshipStatus: m.status,
      viewerRole: m.mentorId === userId ? "mentor" : "mentee",
      partnerId,
      partnerName,
      partnerImage: partner?.profileImage ?? null,
      timezone: tz,
      currentStreak: evaluated.currentStreak,
      longestStreak: evaluated.longestStreak,
      totalCompletedWeeks: evaluated.totalCompletedWeeks,
      lastCompletedWeekStart: evaluated.lastCompletedWeekStart,
      lastActivityAt: sr?.lastActivityAt ? sr.lastActivityAt.toISOString() : null,
      status: evaluated.status,
      statusExplanation: evaluated.statusExplanation,
      currentWeek: evaluated.currentWeek,
      nextMilestone: evaluated.nextMilestone,
      progressToNextPercent: evaluated.progressToNextPercent,
      recentWeeks: evaluated.recentWeeks,
    };
  });
}

export async function getSinglePartnershipStreakForParticipant(
  mentorshipId: string,
  viewerUserId: string,
): Promise<PartnershipStreakSummary | null> {
  const all = await getPartnershipSummariesForUser(viewerUserId);
  return all.find((p) => p.mentorshipId === mentorshipId) ?? null;
}

export async function getStreakDashboardSummary(
  userId: string,
): Promise<StreakDashboardSummary> {
  const [individual, partnerships] = await Promise.all([
    recomputeAndPersistIndividualStreak(userId),
    getPartnershipSummariesForUser(userId),
  ]);

  const activePartnershipsCount = partnerships.filter(
    (p) => p.mentorshipStatus === "active",
  ).length;

  return {
    individual,
    featuredPartnership: pickFeaturedPartnership(partnerships),
    activePartnershipsCount,
    totalPartnershipsCount: partnerships.length,
  };
}

export async function getStreakDetailsForUser(
  userId: string,
): Promise<StreakDetailsPayload> {
  const db = getDb();
  const [individual, partnerships, settings, activityRows, achievementRows] =
    await Promise.all([
      recomputeAndPersistIndividualStreak(userId),
      getPartnershipSummariesForUser(userId),
      getOrCreateStreakSettings(userId),
      db
        .select()
        .from(streakActivities)
        .where(
          or(
            and(eq(streakActivities.userId, userId), eq(streakActivities.scope, "individual")),
            and(
              eq(streakActivities.scope, "partnership"),
              eq(streakActivities.userId, userId),
            ),
          ),
        )
        .orderBy(desc(streakActivities.occurredAt))
        .limit(120),
      db
        .select()
        .from(streakAchievements)
        .where(eq(streakAchievements.userId, userId))
        .orderBy(desc(streakAchievements.achievedAt)),
    ]);

  // Also include partner's activities for mentorships the user owns (visible ONLY to connection members!)
  const userMentorshipIds = partnerships.map((p) => p.mentorshipId);
  const partnerActivityRows =
    userMentorshipIds.length > 0
      ? await db
          .select()
          .from(streakActivities)
          .where(
            and(
              eq(streakActivities.scope, "partnership"),
              inArray(streakActivities.mentorshipId, userMentorshipIds),
            ),
          )
          .orderBy(desc(streakActivities.occurredAt))
          .limit(80)
      : [];

  const combinedMap = new Map<string, (typeof activityRows)[number]>();
  for (const row of [...activityRows, ...partnerActivityRows]) {
    combinedMap.set(row.id, row);
  }
  const combinedActivities = Array.from(combinedMap.values()).sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
  );

  const partnershipById = new Map(partnerships.map((p) => [p.mentorshipId, p]));

  // Build 84-day (12-week) individual activity heatmap calendar in user's local TZ
  const dayCounts = new Map<string, number>();
  for (const row of activityRows) {
    if (row.scope !== "individual") continue;
    const localKey = getLocalDateKey(row.occurredAt, settings.timezone);
    dayCounts.set(localKey, (dayCounts.get(localKey) ?? 0) + 1);
  }

  const todayKey = getLocalDateKey(new Date(), settings.timezone);
  const calendarDays: StreakCalendarDay[] = [];
  for (let i = 83; i >= 0; i -= 1) {
    const dk = addDaysToDateKey(todayKey, -i);
    const count = dayCounts.get(dk) ?? 0;
    calendarDays.push({
      dateKey: dk,
      count,
      qualified: count > 0,
    });
  }

  const activities: StreakActivityItem[] = combinedActivities.slice(0, 60).map((row) => {
    const p = row.mentorshipId ? partnershipById.get(row.mentorshipId) : undefined;
    return {
      id: row.id,
      scope: row.scope,
      mentorshipId: row.mentorshipId ?? null,
      participantRole:
        row.participantRole === "mentor" || row.participantRole === "mentee"
          ? row.participantRole
          : "self",
      activityType: row.activityType,
      sourceEntityType: row.sourceEntityType,
      sourceEntityId: row.sourceEntityId ?? null,
      periodKey: row.periodKey,
      occurredAt: row.occurredAt.toISOString(),
      label: formatStreakActivityLabel(row.activityType),
      partnerName: p?.partnerName ?? null,
    };
  });

  const achievements: StreakAchievementItem[] = achievementRows.map((a) => ({
    id: a.id,
    scope: a.scope,
    mentorshipId: a.mentorshipId ?? null,
    milestoneKey: a.milestoneKey,
    title: a.title,
    threshold: a.threshold,
    achievedAt: a.achievedAt.toISOString(),
    partnerName: a.mentorshipId ? partnershipById.get(a.mentorshipId)?.partnerName ?? null : null,
  }));

  return {
    individual,
    partnerships,
    calendarDays,
    activities,
    achievements,
    settings,
  };
}

export async function updateUserStreakPreferences(
  userId: string,
  patch: Partial<StreakNotificationSettingsItem>,
): Promise<StreakNotificationSettingsItem> {
  const db = getDb();
  const current = await getOrCreateStreakSettings(userId);
  const next: StreakNotificationSettingsItem = {
    timezone: normalizeTimezone(patch.timezone ?? current.timezone),
    individualRemindersEnabled:
      patch.individualRemindersEnabled ?? current.individualRemindersEnabled,
    individualAtRiskEnabled:
      patch.individualAtRiskEnabled ?? current.individualAtRiskEnabled,
    individualMilestoneEnabled:
      patch.individualMilestoneEnabled ?? current.individualMilestoneEnabled,
    partnershipRemindersEnabled:
      patch.partnershipRemindersEnabled ?? current.partnershipRemindersEnabled,
    partnershipAtRiskEnabled:
      patch.partnershipAtRiskEnabled ?? current.partnershipAtRiskEnabled,
    partnershipCompletedEnabled:
      patch.partnershipCompletedEnabled ?? current.partnershipCompletedEnabled,
    partnershipMilestoneEnabled:
      patch.partnershipMilestoneEnabled ?? current.partnershipMilestoneEnabled,
    reminderHourLocal: patch.reminderHourLocal ?? current.reminderHourLocal,
  };

  const now = new Date();
  await db
    .update(streakNotificationSettings)
    .set({
      ...next,
      updatedAt: now,
    })
    .where(eq(streakNotificationSettings.userId, userId));

  await db
    .insert(userStreaks)
    .values({ userId, timezone: next.timezone, updatedAt: now })
    .onConflictDoUpdate({
      target: userStreaks.userId,
      set: { timezone: next.timezone, updatedAt: now },
    });

  // Sync preferences with existing notification_preferences table
  const prefSyncRows: Array<{ type: NotificationType; enabled: boolean }> = [
    { type: "streak_reminder_individual", enabled: next.individualRemindersEnabled },
    { type: "streak_at_risk_individual", enabled: next.individualAtRiskEnabled },
    { type: "streak_milestone_individual", enabled: next.individualMilestoneEnabled },
    { type: "streak_reminder_partnership", enabled: next.partnershipRemindersEnabled },
    { type: "streak_at_risk_partnership", enabled: next.partnershipAtRiskEnabled },
    { type: "streak_week_completed", enabled: next.partnershipCompletedEnabled },
    { type: "streak_milestone_partnership", enabled: next.partnershipMilestoneEnabled },
  ];

  for (const item of prefSyncRows) {
    await db
      .insert(notificationPreferences)
      .values({
        userId,
        notificationType: item.type,
        inAppEnabled: item.enabled,
        emailEnabled: item.enabled,
        pushEnabled: item.enabled,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          notificationPreferences.userId,
          notificationPreferences.notificationType,
        ],
        set: {
          inAppEnabled: item.enabled,
          emailEnabled: item.enabled,
          pushEnabled: item.enabled,
          updatedAt: now,
        },
      });
  }

  return next;
}

export async function reconcileStreaksAndSendReminders(referenceDate = new Date()) {
  const db = getDb();
  let individualReconciled = 0;
  let individualRemindersSent = 0;
  let individualAtRiskSent = 0;
  let partnershipReconciled = 0;
  let partnershipRemindersSent = 0;
  let partnershipAtRiskSent = 0;

  // 1. Reconcile active/paused individual streaks & send timezone-aware daily reminders
  const [activeUsers, allSettings] = await Promise.all([
    db.select({ id: users.id }).from(users).where(eq(users.status, "active")),
    db.select().from(streakNotificationSettings),
  ]);
  const settingsByUser = new Map(allSettings.map((s) => [s.userId, s]));

  for (const u of activeUsers) {
    try {
      const summary = await recomputeAndPersistIndividualStreak(u.id, referenceDate);
      individualReconciled += 1;

      const s = settingsByUser.get(u.id);
      const tz = normalizeTimezone(s?.timezone ?? summary.timezone);
      const localHour = getLocalHour(referenceDate, tz);
      const reminderHour = s?.reminderHourLocal ?? 18;
      const todayKey = summary.todayDateKey;

      if (!summary.completedToday && localHour >= reminderHour) {
        if (summary.status === "at_risk" && (s?.individualAtRiskEnabled ?? true)) {
          const sent = await dispatchDeduplicatedNotification({
            dedupeKey: `ind_at_risk:${u.id}:${todayKey}`,
            userId: u.id,
            notificationType: "streak_at_risk_individual",
            periodKey: todayKey,
            title: `Keep your ${summary.currentStreak}-day Growth Streak alive!`,
            message:
              "Complete a learning task, goal milestone, progress update, or reflection today before midnight.",
            actionUrl: "/streaks",
          });
          if (sent) individualAtRiskSent += 1;
        } else if (
          summary.totalQualifiedDays > 0 &&
          (s?.individualRemindersEnabled ?? true)
        ) {
          const sent = await dispatchDeduplicatedNotification({
            dedupeKey: `ind_remind:${u.id}:${todayKey}`,
            userId: u.id,
            notificationType: "streak_reminder_individual",
            periodKey: todayKey,
            title: "Daily Growth Check-in",
            message:
              "Start or rebuild your daily Growth Streak today with a quick learning reflection or goal update.",
            actionUrl: "/streaks",
          });
          if (sent) individualRemindersSent += 1;
        }
      }
    } catch (err) {
      console.error(`[streaks:cron] individual reconcile failed for ${u.id}:`, err);
    }
  }

  // 2. Reconcile active mentorship partnership streaks & send weekly Mon–Sun reminders
  const activeMentorships = await db
    .select()
    .from(mentorships)
    .where(eq(mentorships.status, "active"));

  for (const m of activeMentorships) {
    try {
      const evaluated = await recomputeAndPersistPartnershipStreak(m.id, referenceDate);
      if (!evaluated) continue;
      partnershipReconciled += 1;

      if (evaluated.currentWeek.weekCompleted || evaluated.currentWeek.isPausedWeek) {
        continue;
      }

      const streakRow = await ensurePartnershipStreakRow(m.id, m.streakTimezone);
      const tz = normalizeTimezone(streakRow?.timezone ?? m.streakTimezone);
      const weekdayMon0 = getLocalWeekdayMon0(referenceDate, tz); // 0=Mon..6=Sun
      const weekKey = evaluated.currentWeek.weekStartDate;

      const pairUsers = await db
        .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(inArray(users.id, [m.mentorId, m.menteeId]));
      const nameMap = new Map(
        pairUsers.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
      );

      const checks: Array<{
        userId: string;
        partnerName: string;
        contributed: boolean;
      }> = [
        {
          userId: m.mentorId,
          partnerName: nameMap.get(m.menteeId) ?? "your mentee",
          contributed: evaluated.currentWeek.mentorContributed,
        },
        {
          userId: m.menteeId,
          partnerName: nameMap.get(m.mentorId) ?? "your mentor",
          contributed: evaluated.currentWeek.menteeContributed,
        },
      ];

      for (const participant of checks) {
        if (participant.contributed) continue;
        const pSettings =
          settingsByUser.get(participant.userId) ??
          (await getOrCreateStreakSettings(participant.userId));

        // Sunday (weekdayMon0 === 6): urgent partnership at-risk reminder
        if (
          weekdayMon0 >= 6 &&
          evaluated.currentStreak > 0 &&
          pSettings.partnershipAtRiskEnabled
        ) {
          const sent = await dispatchDeduplicatedNotification({
            dedupeKey: `part_at_risk:${m.id}:${participant.userId}:${weekKey}`,
            userId: participant.userId,
            mentorshipId: m.id,
            notificationType: "streak_at_risk_partnership",
            periodKey: weekKey,
            title: `Partnership Streak at Risk (${evaluated.currentStreak}w)`,
            message: `This week ends tonight! Complete a qualifying mentorship action with ${participant.partnerName} to protect your ${evaluated.currentStreak}-week streak.`,
            actionUrl: `/mentorships/${m.id}`,
            relatedEntityId: m.id,
          });
          if (sent) partnershipAtRiskSent += 1;
        } else if (weekdayMon0 >= 3 && pSettings.partnershipRemindersEnabled) {
          // Thursday–Saturday gentle weekly reminder if this participant hasn't contributed yet
          const sent = await dispatchDeduplicatedNotification({
            dedupeKey: `part_remind:${m.id}:${participant.userId}:${weekKey}`,
            userId: participant.userId,
            mentorshipId: m.id,
            notificationType: "streak_reminder_partnership",
            periodKey: weekKey,
            title: `Weekly Check-in with ${participant.partnerName}`,
            message: `Log one qualifying mentorship action before Sunday night to complete this week's partnership streak with ${participant.partnerName}.`,
            actionUrl: `/mentorships/${m.id}`,
            relatedEntityId: m.id,
          });
          if (sent) partnershipRemindersSent += 1;
        }
      }
    } catch (err) {
      console.error(`[streaks:cron] partnership reconcile failed for ${m.id}:`, err);
    }
  }

  return {
    individualReconciled,
    individualRemindersSent,
    individualAtRiskSent,
    partnershipReconciled,
    partnershipRemindersSent,
    partnershipAtRiskSent,
  };
}
