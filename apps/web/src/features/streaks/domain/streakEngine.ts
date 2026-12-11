import {
  INDIVIDUAL_STREAK_MILESTONES,
  PARTNERSHIP_STREAK_MILESTONES,
  type IndividualStreakSummary,
  type MentorshipStatus,
  type PartnershipStreakSummary,
  type PartnershipWeekSummary,
  type StreakHealthState,
  type StreakMilestoneDefinition,
} from "@interlink/types";

export function normalizeTimezone(timeZone: string | null | undefined): string {
  const candidate = timeZone?.trim();
  if (!candidate) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return "UTC";
  }
}

export function getLocalDateKey(date: Date, timeZone: string): string {
  const tz = normalizeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getLocalHour(date: Date, timeZone: string): number {
  const tz = normalizeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const raw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  return raw === 24 ? 0 : raw;
}

export function getLocalWeekdayMon0(date: Date, timeZone: string): number {
  const dateKey = getLocalDateKey(date, timeZone);
  const utc = parseDateKeyToUtc(dateKey);
  const sun0 = utc.getUTCDay();
  return sun0 === 0 ? 6 : sun0 - 1;
}

function parseDateKeyToUtc(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKeyToUtc(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function diffCalendarDays(fromKey: string, toKey: string): number {
  const fromMs = parseDateKeyToUtc(fromKey).getTime();
  const toMs = parseDateKeyToUtc(toKey).getTime();
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Returns the Monday date key (`YYYY-MM-DD`) of the ISO week containing `date`
 * in the supplied IANA timezone. Weeks run Monday -> Sunday.
 */
export function getLocalWeekStartDateKey(date: Date, timeZone: string): string {
  const localDateKey = getLocalDateKey(date, timeZone);
  const utc = parseDateKeyToUtc(localDateKey);
  const sun0 = utc.getUTCDay();
  const offsetToMonday = sun0 === 0 ? -6 : 1 - sun0;
  return addDaysToDateKey(localDateKey, offsetToMonday);
}

export function getWeekEndDateKey(weekStartDate: string): string {
  return addDaysToDateKey(weekStartDate, 6);
}

export function enumerateWeekStarts(fromWeekStart: string, toWeekStart: string): string[] {
  if (fromWeekStart > toWeekStart) return [];
  const list: string[] = [];
  let cursor = fromWeekStart;
  let guard = 0;
  while (cursor <= toWeekStart && guard < 600) {
    list.push(cursor);
    cursor = addDaysToDateKey(cursor, 7);
    guard += 1;
  }
  return list;
}

export function findNextMilestone(
  currentValue: number,
  milestones: readonly StreakMilestoneDefinition[],
): { next: StreakMilestoneDefinition | null; progressPercent: number } {
  const next = milestones.find((m) => m.threshold > currentValue) ?? null;
  if (!next) {
    return { next: null, progressPercent: 100 };
  }
  const prevThreshold =
    [...milestones]
      .reverse()
      .find((m) => m.threshold <= currentValue)?.threshold ?? 0;
  const span = Math.max(1, next.threshold - prevThreshold);
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round(((currentValue - prevThreshold) / span) * 100)),
  );
  return { next, progressPercent };
}

export function getUnlockedMilestones(
  streakCount: number,
  milestones: readonly StreakMilestoneDefinition[],
): StreakMilestoneDefinition[] {
  return milestones.filter((m) => streakCount >= m.threshold);
}

export interface EvaluatedIndividualStreak {
  currentStreak: number;
  longestStreak: number;
  totalQualifiedDays: number;
  completedToday: boolean;
  todayDateKey: string;
  lastQualifiedDate: string | null;
  status: StreakHealthState;
  statusExplanation: string;
  nextMilestone: StreakMilestoneDefinition | null;
  progressToNextPercent: number;
}

export function evaluateIndividualStreak(params: {
  qualifiedDateKeys: string[];
  storedLongestStreak?: number;
  timeZone: string;
  referenceDate?: Date;
}): EvaluatedIndividualStreak {
  const referenceDate = params.referenceDate ?? new Date();
  const tz = normalizeTimezone(params.timeZone);
  const todayDateKey = getLocalDateKey(referenceDate, tz);
  const yesterdayDateKey = addDaysToDateKey(todayDateKey, -1);

  const uniqueDates = Array.from(
    new Set(params.qualifiedDateKeys.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayDateKey)),
  ).sort();

  const totalQualifiedDays = uniqueDates.length;
  const lastQualifiedDate = totalQualifiedDays > 0 ? uniqueDates[totalQualifiedDays - 1]! : null;

  let maxRun = 0;
  let run = 0;
  for (let i = 0; i < uniqueDates.length; i += 1) {
    if (i === 0) {
      run = 1;
    } else {
      const gap = diffCalendarDays(uniqueDates[i - 1]!, uniqueDates[i]!);
      run = gap === 1 ? run + 1 : 1;
    }
    if (run > maxRun) maxRun = run;
  }

  let currentStreak = 0;
  let completedToday = false;
  let status: StreakHealthState = "new";
  let statusExplanation =
    "Complete a qualifying learning task, goal, progress update, or reflection today to start your growth streak.";

  if (lastQualifiedDate) {
    if (lastQualifiedDate === todayDateKey) {
      completedToday = true;
      currentStreak = run;
      status = "active";
      statusExplanation =
        currentStreak === 1
          ? "Active today! Come back tomorrow to build a consecutive day streak."
          : `Active today with ${currentStreak} consecutive days of verified growth.`;
    } else if (lastQualifiedDate === yesterdayDateKey) {
      currentStreak = run;
      status = "at_risk";
      statusExplanation =
        `Your ${currentStreak}-day streak is at risk. Complete a qualifying activity before midnight (${tz}) to keep it alive.`;
    } else {
      currentStreak = 0;
      status = "expired";
      statusExplanation =
        "A calendar day passed without a qualifying activity, resetting your active streak. Your longest streak and unlocked badges are preserved.";
    }
  }

  const longestStreak = Math.max(params.storedLongestStreak ?? 0, maxRun);
  const { next, progressPercent } = findNextMilestone(
    currentStreak,
    INDIVIDUAL_STREAK_MILESTONES,
  );

  return {
    currentStreak,
    longestStreak,
    totalQualifiedDays,
    completedToday,
    todayDateKey,
    lastQualifiedDate,
    status,
    statusExplanation,
    nextMilestone: next,
    progressToNextPercent: progressPercent,
  };
}

export interface PartnershipWeekRecordInput {
  weekStartDate: string;
  mentorQualified: boolean;
  menteeQualified: boolean;
  isPausedWeek: boolean;
  mentorFirstActivityAt: Date | null;
  menteeFirstActivityAt: Date | null;
  completedAt: Date | null;
}

export interface EvaluatedPartnershipStreak {
  currentStreak: number;
  longestStreak: number;
  totalCompletedWeeks: number;
  lastCompletedWeekStart: string | null;
  status: StreakHealthState;
  statusExplanation: string;
  currentWeek: PartnershipWeekSummary;
  nextMilestone: StreakMilestoneDefinition | null;
  progressToNextPercent: number;
  recentWeeks: PartnershipWeekSummary[];
}

export function evaluatePartnershipStreak(params: {
  mentorshipStatus: MentorshipStatus;
  weekRecords: PartnershipWeekRecordInput[];
  storedLongestStreak?: number;
  timeZone: string;
  referenceDate?: Date;
}): EvaluatedPartnershipStreak {
  const referenceDate = params.referenceDate ?? new Date();
  const tz = normalizeTimezone(params.timeZone);
  const currentWeekStart = getLocalWeekStartDateKey(referenceDate, tz);

  const weekMap = new Map<string, PartnershipWeekRecordInput>();
  for (const row of params.weekRecords) {
    weekMap.set(row.weekStartDate, row);
  }

  const sortedRecordedWeeks = Array.from(weekMap.keys())
    .filter((w) => w <= currentWeekStart)
    .sort();

  const earliestWeekStart =
    sortedRecordedWeeks.length > 0 ? sortedRecordedWeeks[0]! : currentWeekStart;

  const allWeeks = enumerateWeekStarts(earliestWeekStart, currentWeekStart);

  let run = 0;
  let maxRun = 0;
  let totalCompletedWeeks = 0;
  let lastCompletedWeekStart: string | null = null;

  for (const weekStart of allWeeks) {
    const rec = weekMap.get(weekStart);
    const completed = Boolean(rec && rec.mentorQualified && rec.menteeQualified);
    const paused = Boolean(rec?.isPausedWeek);

    if (paused) {
      // Paused weeks neither increment nor penalize the partnership streak.
      if (completed) {
        totalCompletedWeeks += 1;
        lastCompletedWeekStart = weekStart;
      }
      continue;
    }

    if (completed) {
      run += 1;
      totalCompletedWeeks += 1;
      lastCompletedWeekStart = weekStart;
      if (run > maxRun) maxRun = run;
    } else if (weekStart !== currentWeekStart) {
      run = 0;
    }
  }

  const curRow = weekMap.get(currentWeekStart);
  const currentWeekCompleted = Boolean(curRow?.mentorQualified && curRow?.menteeQualified);
  const currentWeek: PartnershipWeekSummary = {
    weekStartDate: currentWeekStart,
    weekEndDate: getWeekEndDateKey(currentWeekStart),
    mentorContributed: Boolean(curRow?.mentorQualified),
    menteeContributed: Boolean(curRow?.menteeQualified),
    weekCompleted: currentWeekCompleted,
    isPausedWeek: Boolean(curRow?.isPausedWeek) || params.mentorshipStatus === "paused",
    mentorFirstActivityAt: curRow?.mentorFirstActivityAt
      ? curRow.mentorFirstActivityAt.toISOString()
      : null,
    menteeFirstActivityAt: curRow?.menteeFirstActivityAt
      ? curRow.menteeFirstActivityAt.toISOString()
      : null,
    completedAt: curRow?.completedAt ? curRow.completedAt.toISOString() : null,
  };

  let currentStreak = run;
  let status: StreakHealthState = "new";
  let statusExplanation =
    "Complete at least one mentor activity and one mentee activity during the same Mon–Sun week to activate your partnership streak.";

  if (
    params.mentorshipStatus === "completed" ||
    params.mentorshipStatus === "terminated"
  ) {
    currentStreak = 0;
    status = "ended";
    statusExplanation =
      "This mentorship has ended. New streak accumulation is closed while your longest partnership streak and unlocked milestones are preserved.";
  } else if (params.mentorshipStatus === "paused") {
    status = "paused";
    statusExplanation =
      "This mentorship is paused. Your partnership streak is safely preserved with no weekly penalty until you resume.";
  } else if (currentWeekCompleted) {
    status = "active";
    statusExplanation =
      currentStreak === 1
        ? "Week completed! Both mentor and mentee contributed this week."
        : `Active partnership streak (${currentStreak} consecutive weeks)! Both of you checked in this week.`;
  } else if (run > 0) {
    status = "at_risk";
    if (currentWeek.mentorContributed && !currentWeek.menteeContributed) {
      statusExplanation =
        "Your mentor already contributed this week. Waiting for a mentee qualifying activity before Sunday night to extend the streak.";
    } else if (!currentWeek.mentorContributed && currentWeek.menteeContributed) {
      statusExplanation =
        "Your mentee already contributed this week. Waiting for a mentor review, feedback, or session completion before Sunday night.";
    } else {
      statusExplanation =
        "Neither partner has logged a qualifying activity yet this week. Both participants must contribute before Sunday to keep the streak alive.";
    }
  } else if (currentWeek.mentorContributed || currentWeek.menteeContributed) {
    status = "at_risk";
    statusExplanation = currentWeek.mentorContributed
      ? "Mentor contributed this week — one qualifying mentee activity completes the week!"
      : "Mentee contributed this week — one qualifying mentor activity completes the week!";
  } else if (lastCompletedWeekStart) {
    status = "expired";
    currentStreak = 0;
    statusExplanation =
      "An active week ended without both mentor and mentee completing a qualifying activity, resetting the current streak. Historical achievements remain saved.";
  }

  const longestStreak = Math.max(params.storedLongestStreak ?? 0, maxRun);
  const { next, progressPercent } = findNextMilestone(
    currentStreak,
    PARTNERSHIP_STREAK_MILESTONES,
  );

  // Return last 8 weeks (most recent first) for UI timeline tracker
  const recentWeekStarts: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    recentWeekStarts.push(addDaysToDateKey(currentWeekStart, -i * 7));
  }
  const recentWeeks: PartnershipWeekSummary[] = recentWeekStarts.map((ws) => {
    const row = weekMap.get(ws);
    return {
      weekStartDate: ws,
      weekEndDate: getWeekEndDateKey(ws),
      mentorContributed: Boolean(row?.mentorQualified),
      menteeContributed: Boolean(row?.menteeQualified),
      weekCompleted: Boolean(row?.mentorQualified && row?.menteeQualified),
      isPausedWeek:
        Boolean(row?.isPausedWeek) ||
        (ws === currentWeekStart && params.mentorshipStatus === "paused"),
      mentorFirstActivityAt: row?.mentorFirstActivityAt
        ? row.mentorFirstActivityAt.toISOString()
        : null,
      menteeFirstActivityAt: row?.menteeFirstActivityAt
        ? row.menteeFirstActivityAt.toISOString()
        : null,
      completedAt: row?.completedAt ? row.completedAt.toISOString() : null,
    };
  });

  return {
    currentStreak,
    longestStreak,
    totalCompletedWeeks,
    lastCompletedWeekStart,
    status,
    statusExplanation,
    currentWeek,
    nextMilestone: next,
    progressToNextPercent: progressPercent,
    recentWeeks,
  };
}

const ACTIVITY_LABELS: Record<string, string> = {
  learning_task_completed: "Completed an assigned learning task",
  personal_goal_completed: "Completed a personal development goal",
  learning_reflection_submitted: "Submitted a learning reflection",
  learning_module_completed: "Completed a learning module",
  progress_update_submitted: "Submitted a progress update",
  educational_activity_completed: "Completed an educational activity",
  assignment_reviewed: "Reviewed mentee submission",
  assignment_feedback_provided: "Provided mentor feedback",
  mentorship_session_completed: "Completed mentorship session (mentor)",
  mentee_progress_reviewed: "Reviewed mentee progress",
  milestone_approved: "Approved learning milestone",
  assignment_submitted: "Submitted assignment / evidence",
  mentorship_session_attended: "Attended mentorship session (mentee)",
  feedback_reflection_submitted: "Reflected on mentor feedback",
  milestone_completed: "Completed agreed milestone",
};

export function formatStreakActivityLabel(activityType: string): string {
  return ACTIVITY_LABELS[activityType] ?? activityType.replace(/_/g, " ");
}

export function buildIndividualSummaryPayload(
  evaluated: EvaluatedIndividualStreak,
  timezone: string,
  todayActivityCount: number,
  lastActivityAt: Date | null,
): IndividualStreakSummary {
  return {
    currentStreak: evaluated.currentStreak,
    longestStreak: evaluated.longestStreak,
    totalQualifiedDays: evaluated.totalQualifiedDays,
    timezone: normalizeTimezone(timezone),
    completedToday: evaluated.completedToday,
    todayDateKey: evaluated.todayDateKey,
    todayActivityCount,
    lastQualifiedDate: evaluated.lastQualifiedDate,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
    status: evaluated.status,
    statusExplanation: evaluated.statusExplanation,
    nextMilestone: evaluated.nextMilestone,
    progressToNextPercent: evaluated.progressToNextPercent,
  };
}

export function pickFeaturedPartnership(
  partnerships: PartnershipStreakSummary[],
): PartnershipStreakSummary | null {
  if (partnerships.length === 0) return null;
  const active = partnerships.filter((p) => p.mentorshipStatus === "active");
  const pool = active.length > 0 ? active : partnerships;
  return [...pool].sort((a, b) => {
    if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
    const aPartial =
      Number(a.currentWeek.mentorContributed) + Number(a.currentWeek.menteeContributed);
    const bPartial =
      Number(b.currentWeek.mentorContributed) + Number(b.currentWeek.menteeContributed);
    if (bPartial !== aPartial) return bPartial - aPartial;
    const aTime = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
    const bTime = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
    return bTime - aTime;
  })[0]!;
}
