import {
  BILLING_CADENCES,
  MENTORSHIP_STATUSES,
  PAYMENT_STATUSES,
  REQUEST_STATUSES,
} from "@interlink/types";
import { sql } from "drizzle-orm";
import {
  check,
  boolean,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { mentorshipGroups } from "./groups";
import { sessionPreferenceEnum } from "./profiles";
import { users } from "./users";

export const requestStatusEnum = pgEnum("request_status", REQUEST_STATUSES);
export const mentorshipStatusEnum = pgEnum("mentorship_status", MENTORSHIP_STATUSES);
export const reviewVisibilityEnum = pgEnum("review_visibility", ["private", "public"]);
export const billingCadenceEnum = pgEnum("billing_cadence", BILLING_CADENCES);
export const paymentStatusEnum = pgEnum("payment_status", PAYMENT_STATUSES);

export const mentorshipRequests = pgTable(
  "mentorship_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    menteeId: uuid("mentee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mentorId: uuid("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    introductionMessage: text("introduction_message").notNull(),
    careerObjective: text("career_objective").notNull(),
    reasonForSelection: text("reason_for_selection").notNull(),
    expectedOutcome: text("expected_outcome").notNull(),
    preferredDuration: varchar("preferred_duration", { length: 80 }).notNull().default("3 months"),
    relevantBackground: text("relevant_background"),
    sessionPreference: sessionPreferenceEnum("session_preference").notNull().default("online"),
    billingCadence: billingCadenceEnum("billing_cadence").notNull().default("free"),
    agreedAmountNgn: integer("agreed_amount_ngn").notNull().default(0),
    currency: varchar("currency", { length: 10 }).notNull().default("USD"),
    agreedAmountCents: integer("agreed_amount_cents").notNull().default(0),
    isPriorityRequest: boolean("is_priority_request").notNull().default(false),
    selectedSlotSummary: varchar("selected_slot_summary", { length: 160 }),
    status: requestStatusEnum("status").notNull().default("pending"),
    mentorNotes: text("mentor_notes"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("no_self_mentorship_request", sql`${table.menteeId} <> ${table.mentorId}`)],
);

export const mentorshipRequestHistory = pgTable("mentorship_request_history", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id")
    .notNull()
    .references(() => mentorshipRequests.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  previousStatus: requestStatusEnum("previous_status"),
  newStatus: requestStatusEnum("new_status").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mentorships = pgTable(
  "mentorships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mentorId: uuid("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    menteeId: uuid("mentee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestId: uuid("request_id")
      .notNull()
      .unique()
      .references(() => mentorshipRequests.id, { onDelete: "restrict" }),
    status: mentorshipStatusEnum("status").notNull().default("active"),
    streakTimezone: varchar("streak_timezone", { length: 80 }).notNull().default("UTC"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    agreedExpectations: text("agreed_expectations"),
    communicationPreferences: text("communication_preferences"),
    startDate: timestamp("start_date", { withTimezone: true }).notNull().defaultNow(),
    endDate: timestamp("end_date", { withTimezone: true }),
    completionSummary: text("completion_summary"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("no_self_mentorship", sql`${table.mentorId} <> ${table.menteeId}`),
    uniqueIndex("unique_active_mentor_mentee_idx")
      .on(table.mentorId, table.menteeId)
      .where(sql`${table.status} IN ('active', 'paused')`),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mentorshipId: uuid("mentorship_id")
      .notNull()
      .references(() => mentorships.id, { onDelete: "cascade" }),
    reviewerId: uuid("reviewer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    revieweeId: uuid("reviewee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    visibility: reviewVisibilityEnum("visibility").notNull().default("private"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("rating_range_check", sql`${table.rating} >= 1 AND ${table.rating} <= 5`),
    uniqueIndex("unique_review_per_mentorship_reviewer").on(table.mentorshipId, table.reviewerId),
  ],
);

export const mentorshipTransactions = pgTable(
  "mentorship_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: uuid("request_id").references(() => mentorshipRequests.id, { onDelete: "cascade" }),
    mentorshipId: uuid("mentorship_id").references(() => mentorships.id, { onDelete: "set null" }),
    groupId: uuid("group_id").references(() => mentorshipGroups.id, { onDelete: "set null" }),
    mentorId: uuid("mentor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    menteeId: uuid("mentee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionKind: varchar("transaction_kind", { length: 40 })
      .notNull()
      .default("one_on_one_session"),
    billingCadence: billingCadenceEnum("billing_cadence").notNull().default("per_session"),
    commissionBps: integer("commission_bps").notNull().default(1500),
    grossAmountCents: integer("gross_amount_cents").notNull().default(0),
    platformFeeCents: integer("platform_fee_cents").notNull().default(0),
    mentorPayoutCents: integer("mentor_payout_cents").notNull().default(0),
    grossAmountNgn: integer("gross_amount_ngn").notNull(),
    platformFeeNgn: integer("platform_fee_ngn").notNull(),
    mentorPayoutNgn: integer("mentor_payout_ngn").notNull(),
    currency: varchar("currency", { length: 10 }).notNull().default("USD"),
    provider: varchar("provider", { length: 40 }).notNull().default("stripe"),
    providerReference: varchar("provider_reference", { length: 140 }).unique(),
    providerSessionId: varchar("provider_session_id", { length: 180 }).unique(),
    providerChargeId: varchar("provider_charge_id", { length: 180 }),
    status: paymentStatusEnum("status").notNull().default("pending_checkout"),
    payoutId: uuid("payout_id"),
    refundedAmountCents: integer("refunded_amount_cents").notNull().default(0),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    refundReason: text("refund_reason"),
    failureReason: text("failure_reason"),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("non_negative_transaction_amounts", sql`${table.grossAmountNgn} >= 0 AND ${table.platformFeeNgn} >= 0 AND ${table.mentorPayoutNgn} >= 0`),
    check("split_sum_equals_gross", sql`${table.platformFeeNgn} + ${table.mentorPayoutNgn} = ${table.grossAmountNgn}`),
    check("non_negative_transaction_cents", sql`${table.grossAmountCents} >= 0 AND ${table.platformFeeCents} >= 0 AND ${table.mentorPayoutCents} >= 0`),
    check("split_cents_sum_equals_gross", sql`${table.platformFeeCents} + ${table.mentorPayoutCents} = ${table.grossAmountCents}`),
  ],
);
