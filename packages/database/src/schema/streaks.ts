import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { STREAK_SCOPES } from "@interlink/types";
import { mentorships } from "./mentorships";
import { users } from "./users";

export const streakScopeEnum = pgEnum("streak_scope", STREAK_SCOPES);

export const userStreaks = pgTable("user_streaks", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  timezone: varchar("timezone", { length: 80 }).notNull().default("UTC"),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  totalQualifiedDays: integer("total_qualified_days").notNull().default(0),
  lastQualifiedDate: varchar("last_qualified_date", { length: 10 }),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const partnershipStreaks = pgTable(
  "partnership_streaks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mentorshipId: uuid("mentorship_id")
      .notNull()
      .unique()
      .references(() => mentorships.id, { onDelete: "cascade" }),
    mentorId: uuid("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    menteeId: uuid("mentee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    timezone: varchar("timezone", { length: 80 }).notNull().default("UTC"),
    currentStreak: integer("current_streak").notNull().default(0),
    longestStreak: integer("longest_streak").notNull().default(0),
    totalCompletedWeeks: integer("total_completed_weeks").notNull().default(0),
    lastCompletedWeekStart: varchar("last_completed_week_start", { length: 10 }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    pausedSince: timestamp("paused_since", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("partnership_streaks_mentor_idx").on(table.mentorId),
    index("partnership_streaks_mentee_idx").on(table.menteeId),
  ],
);

export const partnershipWeekProgress = pgTable(
  "partnership_week_progress",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mentorshipId: uuid("mentorship_id")
      .notNull()
      .references(() => mentorships.id, { onDelete: "cascade" }),
    weekStartDate: varchar("week_start_date", { length: 10 }).notNull(),
    mentorQualified: boolean("mentor_qualified").notNull().default(false),
    mentorFirstActivityAt: timestamp("mentor_first_activity_at", { withTimezone: true }),
    menteeQualified: boolean("mentee_qualified").notNull().default(false),
    menteeFirstActivityAt: timestamp("mentee_first_activity_at", { withTimezone: true }),
    isPausedWeek: boolean("is_paused_week").notNull().default(false),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("unique_partnership_week_mentorship_date").on(
      table.mentorshipId,
      table.weekStartDate,
    ),
  ],
);

export const streakActivities = pgTable(
  "streak_activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scope: streakScopeEnum("scope").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mentorshipId: uuid("mentorship_id").references(() => mentorships.id, {
      onDelete: "cascade",
    }),
    participantRole: varchar("participant_role", { length: 20 }).notNull().default("self"),
    activityType: varchar("activity_type", { length: 80 }).notNull(),
    sourceEntityType: varchar("source_entity_type", { length: 60 }).notNull(),
    sourceEntityId: varchar("source_entity_id", { length: 160 }),
    idempotencyKey: varchar("idempotency_key", { length: 240 }).notNull().unique(),
    periodKey: varchar("period_key", { length: 10 }).notNull(),
    timezone: varchar("timezone", { length: 80 }).notNull().default("UTC"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("streak_activities_user_scope_period_idx").on(
      table.userId,
      table.scope,
      table.periodKey,
    ),
    index("streak_activities_mentorship_period_idx").on(
      table.mentorshipId,
      table.periodKey,
    ),
  ],
);

export const streakAchievements = pgTable(
  "streak_achievements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scope: streakScopeEnum("scope").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mentorshipId: uuid("mentorship_id").references(() => mentorships.id, {
      onDelete: "cascade",
    }),
    milestoneKey: varchar("milestone_key", { length: 60 }).notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    threshold: integer("threshold").notNull(),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("unique_individual_streak_achievement")
      .on(table.userId, table.milestoneKey)
      .where(sql`${table.scope} = 'individual'`),
    uniqueIndex("unique_partnership_streak_achievement")
      .on(table.mentorshipId, table.userId, table.milestoneKey)
      .where(sql`${table.scope} = 'partnership'`),
  ],
);

export const streakNotificationSettings = pgTable("streak_notification_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  timezone: varchar("timezone", { length: 80 }).notNull().default("UTC"),
  individualRemindersEnabled: boolean("individual_reminders_enabled")
    .notNull()
    .default(true),
  individualAtRiskEnabled: boolean("individual_at_risk_enabled")
    .notNull()
    .default(true),
  individualMilestoneEnabled: boolean("individual_milestone_enabled")
    .notNull()
    .default(true),
  partnershipRemindersEnabled: boolean("partnership_reminders_enabled")
    .notNull()
    .default(true),
  partnershipAtRiskEnabled: boolean("partnership_at_risk_enabled")
    .notNull()
    .default(true),
  partnershipCompletedEnabled: boolean("partnership_completed_enabled")
    .notNull()
    .default(true),
  partnershipMilestoneEnabled: boolean("partnership_milestone_enabled")
    .notNull()
    .default(true),
  reminderHourLocal: integer("reminder_hour_local").notNull().default(18),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const streakNotificationDispatches = pgTable(
  "streak_notification_dispatches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dedupeKey: varchar("dedupe_key", { length: 240 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mentorshipId: uuid("mentorship_id").references(() => mentorships.id, {
      onDelete: "cascade",
    }),
    notificationType: varchar("notification_type", { length: 80 }).notNull(),
    periodKey: varchar("period_key", { length: 20 }).notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("streak_notif_dispatch_user_idx").on(table.userId, table.periodKey)],
);
