import {
  MEMBERSHIP_TIERS,
  PAYOUT_STATUSES,
  SUBSCRIPTION_BILLING_INTERVALS,
  SUBSCRIPTION_STATUSES,
} from "@interlink/types";
import {
  boolean,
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
import { users } from "./users";

export const membershipTierEnum = pgEnum("membership_tier", MEMBERSHIP_TIERS);
export const subscriptionStatusEnum = pgEnum("subscription_status", SUBSCRIPTION_STATUSES);
export const billingIntervalEnum = pgEnum("billing_interval", SUBSCRIPTION_BILLING_INTERVALS);
export const payoutStatusEnum = pgEnum("payout_status", PAYOUT_STATUSES);

export const membershipTierInterests = pgTable("membership_tier_interests", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  email: varchar("email", { length: 320 }).notNull(),
  fullName: varchar("full_name", { length: 160 }).notNull(),
  tier: membershipTierEnum("tier").notNull().default("plus"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const subscriptionPlans = pgTable("subscription_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: membershipTierEnum("slug").notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  tagline: varchar("tagline", { length: 240 }).notNull().default(""),
  description: text("description").notNull().default(""),
  monthlyPriceCents: integer("monthly_price_cents").notNull().default(0),
  annualPriceCents: integer("annual_price_cents").notNull().default(0),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  commissionBps: integer("commission_bps").notNull().default(1500),
  isCustomPricing: boolean("is_custom_pricing").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  featuresJson: jsonb("features_json").$type<string[]>().notNull().default([]),
  entitlementKeys: jsonb("entitlement_keys").$type<string[]>().notNull().default([]),
  stripeMonthlyPriceId: varchar("stripe_monthly_price_id", { length: 160 }),
  stripeAnnualPriceId: varchar("stripe_annual_price_id", { length: 160 }),
  paystackMonthlyPlanCode: varchar("paystack_monthly_plan_code", { length: 160 }),
  paystackAnnualPlanCode: varchar("paystack_annual_plan_code", { length: 160 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const organisations = pgTable("organisations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  contactEmail: varchar("contact_email", { length: 320 }).notNull(),
  customPriceCents: integer("custom_price_cents").notNull().default(0),
  billingInterval: billingIntervalEnum("billing_interval").notNull().default("year"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  seatLimit: integer("seat_limit").notNull().default(25),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  contractNotes: text("contract_notes"),
  privateCommunitiesEnabled: boolean("private_communities_enabled").notNull().default(true),
  programmeReportingEnabled: boolean("programme_reporting_enabled").notNull().default(true),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }).notNull().defaultNow(),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const organisationMembers = pgTable(
  "organisation_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 32 }).notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("unique_org_member_user").on(table.organisationId, table.userId)],
);

export const userSubscriptions = pgTable("user_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  planSlug: membershipTierEnum("plan_slug").notNull().default("free"),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  billingInterval: billingIntervalEnum("billing_interval").notNull().default("month"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  unitAmountCents: integer("unit_amount_cents").notNull().default(0),
  provider: varchar("provider", { length: 40 }).notNull().default("stripe"),
  providerCustomerId: varchar("provider_customer_id", { length: 160 }),
  providerSubscriptionId: varchar("provider_subscription_id", { length: 160 }).unique(),
  latestProviderReference: varchar("latest_provider_reference", { length: 160 }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  pastDueSince: timestamp("past_due_since", { withTimezone: true }),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const paymentInvoices = pgTable("payment_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceNumber: varchar("invoice_number", { length: 64 }).notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").references(() => userSubscriptions.id, {
    onDelete: "set null",
  }),
  transactionId: uuid("transaction_id"),
  kind: varchar("kind", { length: 32 }).notNull().default("subscription"),
  status: varchar("status", { length: 24 }).notNull().default("open"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  subtotalCents: integer("subtotal_cents").notNull().default(0),
  commissionCents: integer("commission_cents").notNull().default(0),
  netAmountCents: integer("net_amount_cents").notNull().default(0),
  amountPaidCents: integer("amount_paid_cents").notNull().default(0),
  amountRefundedCents: integer("amount_refunded_cents").notNull().default(0),
  provider: varchar("provider", { length: 40 }).notNull().default("stripe"),
  providerReference: varchar("provider_reference", { length: 160 }).unique(),
  hostedInvoiceUrl: text("hosted_invoice_url"),
  failureReason: text("failure_reason"),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
});

export const mentorPayoutAccounts = pgTable("mentor_payout_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 40 }).notNull().default("stripe_connect"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  accountHolderName: varchar("account_holder_name", { length: 160 }).notNull(),
  bankName: varchar("bank_name", { length: 140 }),
  accountNumberLast4: varchar("account_number_last4", { length: 8 }),
  bankCode: varchar("bank_code", { length: 40 }),
  recipientCode: varchar("recipient_code", { length: 160 }),
  stripeAccountId: varchar("stripe_account_id", { length: 160 }),
  payoutEnabled: boolean("payout_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mentorPayouts = pgTable("mentor_payouts", {
  id: uuid("id").defaultRandom().primaryKey(),
  mentorId: uuid("mentor_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  grossCents: integer("gross_cents").notNull(),
  commissionCents: integer("commission_cents").notNull(),
  netPayoutCents: integer("net_payout_cents").notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  status: payoutStatusEnum("status").notNull().default("pending"),
  provider: varchar("provider", { length: 40 }).notNull().default("stripe_connect"),
  providerTransferReference: varchar("provider_transfer_reference", { length: 160 }).unique(),
  failureReason: text("failure_reason"),
  transactionIds: jsonb("transaction_ids").$type<string[]>().notNull().default([]),
  initiatedBy: uuid("initiated_by").references(() => users.id, { onDelete: "set null" }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: varchar("provider", { length: 40 }).notNull(),
    eventId: varchar("event_id", { length: 180 }).notNull(),
    eventType: varchar("event_type", { length: 120 }).notNull(),
    payloadHash: varchar("payload_hash", { length: 128 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("processed"),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("unique_webhook_provider_event").on(table.provider, table.eventId)],
);
