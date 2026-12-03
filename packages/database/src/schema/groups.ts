import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./users";

export const mentorshipGroups = pgTable("mentorship_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  mentorId: uuid("mentor_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 140 }).notNull(),
  description: text("description").notNull(),
  topic: varchar("topic", { length: 80 }).notNull().default("Mentorship"),
  groupKind: varchar("group_kind", { length: 24 }).notNull().default("community"),
  isPaid: boolean("is_paid").notNull().default(false),
  priceCents: integer("price_cents").notNull().default(0),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  isPremiumOnly: boolean("is_premium_only").notNull().default(false),
  inviteCode: varchar("invite_code", { length: 32 }).notNull().unique(),
  isDiscoverable: boolean("is_discoverable").notNull().default(true),
  requireApproval: boolean("require_approval").notNull().default(false),
  maxMembers: integer("max_members").notNull().default(25),
  activeCallRoomUrl: text("active_call_room_url"),
  activeCallTitle: varchar("active_call_title", { length: 160 }),
  activeCallScheduledFor: timestamp("active_call_scheduled_for", { withTimezone: true }),
  activeCallStartedAt: timestamp("active_call_started_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mentorshipGroupMembers = pgTable(
  "mentorship_group_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => mentorshipGroups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).notNull().default("member"),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("unique_group_member_user").on(table.groupId, table.userId)],
);

export const mentorshipGroupMessages = pgTable("mentorship_group_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => mentorshipGroups.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  replyToMessageId: uuid("reply_to_message_id"),
  content: text("content").notNull(),
  attachmentUrl: text("attachment_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
