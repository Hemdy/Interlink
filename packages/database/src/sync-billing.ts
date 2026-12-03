import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_SUBSCRIPTION_PLANS } from "@interlink/types";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(currentDir, "../../..");
for (const envFile of [".env.local", ".env"]) {
  const fullPath = resolve(rootDir, envFile);
  if (existsSync(fullPath)) {
    config({ path: fullPath });
  }
}

const url = process.env.DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;
if (!url) {
  throw new Error("DATABASE_URL is not configured.");
}

const sql = neon(url);

async function main() {
  // Enum extensions
  await sql`ALTER TYPE membership_tier ADD VALUE IF NOT EXISTS 'organisation'`;
  await sql`ALTER TYPE payment_status ADD VALUE IF NOT EXISTS 'failed'`;

  await sql`
    DO $$ BEGIN
      CREATE TYPE subscription_status AS ENUM ('active', 'trialing', 'past_due', 'cancelled', 'expired');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `;
  await sql`
    DO $$ BEGIN
      CREATE TYPE billing_interval AS ENUM ('month', 'year', 'custom');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `;
  await sql`
    DO $$ BEGIN
      CREATE TYPE payout_status AS ENUM ('pending', 'processing', 'paid', 'failed', 'reversed');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS subscription_plans (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug membership_tier NOT NULL UNIQUE,
      name varchar(120) NOT NULL,
      tagline varchar(240) NOT NULL DEFAULT '',
      description text NOT NULL DEFAULT '',
      monthly_price_cents integer NOT NULL DEFAULT 0,
      annual_price_cents integer NOT NULL DEFAULT 0,
      currency varchar(10) NOT NULL DEFAULT 'USD',
      commission_bps integer NOT NULL DEFAULT 1500,
      is_custom_pricing boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT true,
      features_json jsonb NOT NULL DEFAULT '[]'::jsonb,
      entitlement_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
      stripe_monthly_price_id varchar(160),
      stripe_annual_price_id varchar(160),
      paystack_monthly_plan_code varchar(160),
      paystack_annual_plan_code varchar(160),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS organisations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar(180) NOT NULL,
      slug varchar(120) NOT NULL UNIQUE,
      contact_email varchar(320) NOT NULL,
      custom_price_cents integer NOT NULL DEFAULT 0,
      billing_interval billing_interval NOT NULL DEFAULT 'year',
      currency varchar(10) NOT NULL DEFAULT 'USD',
      seat_limit integer NOT NULL DEFAULT 25,
      status subscription_status NOT NULL DEFAULT 'active',
      contract_notes text,
      private_communities_enabled boolean NOT NULL DEFAULT true,
      programme_reporting_enabled boolean NOT NULL DEFAULT true,
      current_period_start timestamptz NOT NULL DEFAULT now(),
      current_period_end timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS organisation_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role varchar(32) NOT NULL DEFAULT 'member',
      joined_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS unique_org_member_user
    ON organisation_members (organisation_id, user_id)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS user_subscriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      plan_slug membership_tier NOT NULL DEFAULT 'free',
      status subscription_status NOT NULL DEFAULT 'active',
      billing_interval billing_interval NOT NULL DEFAULT 'month',
      currency varchar(10) NOT NULL DEFAULT 'USD',
      unit_amount_cents integer NOT NULL DEFAULT 0,
      provider varchar(40) NOT NULL DEFAULT 'stripe',
      provider_customer_id varchar(160),
      provider_subscription_id varchar(160) UNIQUE,
      latest_provider_reference varchar(160),
      cancel_at_period_end boolean NOT NULL DEFAULT false,
      cancelled_at timestamptz,
      trial_ends_at timestamptz,
      current_period_start timestamptz,
      current_period_end timestamptz,
      past_due_since timestamptz,
      metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS payment_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_number varchar(64) NOT NULL UNIQUE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subscription_id uuid REFERENCES user_subscriptions(id) ON DELETE SET NULL,
      transaction_id uuid,
      kind varchar(32) NOT NULL DEFAULT 'subscription',
      status varchar(24) NOT NULL DEFAULT 'open',
      currency varchar(10) NOT NULL DEFAULT 'USD',
      subtotal_cents integer NOT NULL DEFAULT 0,
      commission_cents integer NOT NULL DEFAULT 0,
      net_amount_cents integer NOT NULL DEFAULT 0,
      amount_paid_cents integer NOT NULL DEFAULT 0,
      amount_refunded_cents integer NOT NULL DEFAULT 0,
      provider varchar(40) NOT NULL DEFAULT 'stripe',
      provider_reference varchar(160) UNIQUE,
      hosted_invoice_url text,
      failure_reason text,
      issued_at timestamptz NOT NULL DEFAULT now(),
      paid_at timestamptz,
      metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS mentor_payout_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      provider varchar(40) NOT NULL DEFAULT 'stripe_connect',
      currency varchar(10) NOT NULL DEFAULT 'USD',
      account_holder_name varchar(160) NOT NULL,
      bank_name varchar(140),
      account_number_last4 varchar(8),
      bank_code varchar(40),
      recipient_code varchar(160),
      stripe_account_id varchar(160),
      payout_enabled boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS mentor_payouts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      mentor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gross_cents integer NOT NULL,
      commission_cents integer NOT NULL,
      net_payout_cents integer NOT NULL,
      currency varchar(10) NOT NULL DEFAULT 'USD',
      status payout_status NOT NULL DEFAULT 'pending',
      provider varchar(40) NOT NULL DEFAULT 'stripe_connect',
      provider_transfer_reference varchar(160) UNIQUE,
      failure_reason text,
      transaction_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      initiated_by uuid REFERENCES users(id) ON DELETE SET NULL,
      processed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider varchar(40) NOT NULL,
      event_id varchar(180) NOT NULL,
      event_type varchar(120) NOT NULL,
      payload_hash varchar(128) NOT NULL,
      status varchar(24) NOT NULL DEFAULT 'processed',
      error_message text,
      processed_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS unique_webhook_provider_event
    ON payment_webhook_events (provider, event_id)
  `;

  // Extend existing tables safely
  await sql`ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS pricing_currency varchar(10) NOT NULL DEFAULT 'USD'`;
  await sql`ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS hourly_rate_cents integer`;
  await sql`ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS session_rate_cents integer`;
  await sql`ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS monthly_rate_cents integer`;
  await sql`ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS is_featured_mentor boolean NOT NULL DEFAULT false`;

  await sql`ALTER TABLE mentorship_groups ADD COLUMN IF NOT EXISTS group_kind varchar(24) NOT NULL DEFAULT 'community'`;
  await sql`ALTER TABLE mentorship_groups ADD COLUMN IF NOT EXISTS is_paid boolean NOT NULL DEFAULT false`;
  await sql`ALTER TABLE mentorship_groups ADD COLUMN IF NOT EXISTS price_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_groups ADD COLUMN IF NOT EXISTS currency varchar(10) NOT NULL DEFAULT 'USD'`;
  await sql`ALTER TABLE mentorship_groups ADD COLUMN IF NOT EXISTS is_premium_only boolean NOT NULL DEFAULT false`;

  await sql`ALTER TABLE mentorship_requests ADD COLUMN IF NOT EXISTS currency varchar(10) NOT NULL DEFAULT 'USD'`;
  await sql`ALTER TABLE mentorship_requests ADD COLUMN IF NOT EXISTS agreed_amount_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_requests ADD COLUMN IF NOT EXISTS is_priority_request boolean NOT NULL DEFAULT false`;

  await sql`ALTER TABLE mentorship_transactions ALTER COLUMN request_id DROP NOT NULL`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES mentorship_groups(id) ON DELETE SET NULL`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS transaction_kind varchar(40) NOT NULL DEFAULT 'one_on_one_session'`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS commission_bps integer NOT NULL DEFAULT 1500`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS gross_amount_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS platform_fee_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS mentor_payout_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS provider_session_id varchar(180) UNIQUE`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS provider_charge_id varchar(180)`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS payout_id uuid`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS refunded_amount_cents integer NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS refunded_at timestamptz`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS refund_reason text`;
  await sql`ALTER TABLE mentorship_transactions ADD COLUMN IF NOT EXISTS failure_reason text`;

  // Seed default plans idempotently
  for (const plan of DEFAULT_SUBSCRIPTION_PLANS) {
    await sql`
      INSERT INTO subscription_plans (
        slug, name, tagline, description, monthly_price_cents, annual_price_cents,
        currency, commission_bps, is_custom_pricing, is_active, features_json, entitlement_keys
      ) VALUES (
        ${plan.slug}, ${plan.name}, ${plan.tagline}, ${plan.description},
        ${plan.monthlyPriceCents}, ${plan.annualPriceCents}, ${plan.currency},
        ${plan.commissionBps}, ${plan.isCustomPricing}, ${plan.isActive},
        ${JSON.stringify(plan.features)}::jsonb,
        ${JSON.stringify(plan.entitlementKeys)}::jsonb
      )
      ON CONFLICT (slug) DO NOTHING
    `;
  }

  console.log("Synced billing schema & default subscription plans successfully.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
