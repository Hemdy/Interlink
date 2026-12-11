DO $$ BEGIN
  CREATE TYPE "public"."streak_scope" AS ENUM('individual', 'partnership');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_reminder_individual';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_at_risk_individual';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_milestone_individual';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_reminder_partnership';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_at_risk_partnership';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_week_completed';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'streak_milestone_partnership';--> statement-breakpoint
ALTER TABLE "mentorships" ADD COLUMN IF NOT EXISTS "streak_timezone" varchar(80) DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "mentorships" ADD COLUMN IF NOT EXISTS "paused_at" timestamp with time zone;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_streaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"timezone" varchar(80) DEFAULT 'UTC' NOT NULL,
	"current_streak" integer DEFAULT 0 NOT NULL,
	"longest_streak" integer DEFAULT 0 NOT NULL,
	"total_qualified_days" integer DEFAULT 0 NOT NULL,
	"last_qualified_date" varchar(10),
	"last_activity_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_streaks_user_id_unique" UNIQUE("user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partnership_streaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mentorship_id" uuid NOT NULL,
	"mentor_id" uuid NOT NULL,
	"mentee_id" uuid NOT NULL,
	"timezone" varchar(80) DEFAULT 'UTC' NOT NULL,
	"current_streak" integer DEFAULT 0 NOT NULL,
	"longest_streak" integer DEFAULT 0 NOT NULL,
	"total_completed_weeks" integer DEFAULT 0 NOT NULL,
	"last_completed_week_start" varchar(10),
	"last_activity_at" timestamp with time zone,
	"paused_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partnership_streaks_mentorship_id_unique" UNIQUE("mentorship_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partnership_week_progress" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mentorship_id" uuid NOT NULL,
	"week_start_date" varchar(10) NOT NULL,
	"mentor_qualified" boolean DEFAULT false NOT NULL,
	"mentor_first_activity_at" timestamp with time zone,
	"mentee_qualified" boolean DEFAULT false NOT NULL,
	"mentee_first_activity_at" timestamp with time zone,
	"is_paused_week" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "streak_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "streak_scope" NOT NULL,
	"user_id" uuid NOT NULL,
	"mentorship_id" uuid,
	"participant_role" varchar(20) DEFAULT 'self' NOT NULL,
	"activity_type" varchar(80) NOT NULL,
	"source_entity_type" varchar(60) NOT NULL,
	"source_entity_id" varchar(160),
	"idempotency_key" varchar(240) NOT NULL,
	"period_key" varchar(10) NOT NULL,
	"timezone" varchar(80) DEFAULT 'UTC' NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streak_activities_idempotency_key_unique" UNIQUE("idempotency_key")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "streak_achievements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "streak_scope" NOT NULL,
	"user_id" uuid NOT NULL,
	"mentorship_id" uuid,
	"milestone_key" varchar(60) NOT NULL,
	"title" varchar(120) NOT NULL,
	"threshold" integer NOT NULL,
	"achieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "streak_notification_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"timezone" varchar(80) DEFAULT 'UTC' NOT NULL,
	"individual_reminders_enabled" boolean DEFAULT true NOT NULL,
	"individual_at_risk_enabled" boolean DEFAULT true NOT NULL,
	"individual_milestone_enabled" boolean DEFAULT true NOT NULL,
	"partnership_reminders_enabled" boolean DEFAULT true NOT NULL,
	"partnership_at_risk_enabled" boolean DEFAULT true NOT NULL,
	"partnership_completed_enabled" boolean DEFAULT true NOT NULL,
	"partnership_milestone_enabled" boolean DEFAULT true NOT NULL,
	"reminder_hour_local" integer DEFAULT 18 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streak_notification_settings_user_id_unique" UNIQUE("user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "streak_notification_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dedupe_key" varchar(240) NOT NULL,
	"user_id" uuid NOT NULL,
	"mentorship_id" uuid,
	"notification_type" varchar(80) NOT NULL,
	"period_key" varchar(20) NOT NULL,
	"dispatched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "streak_notification_dispatches_dedupe_key_unique" UNIQUE("dedupe_key")
);--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "user_streaks" ADD CONSTRAINT "user_streaks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "partnership_streaks" ADD CONSTRAINT "partnership_streaks_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "partnership_streaks" ADD CONSTRAINT "partnership_streaks_mentor_id_users_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "partnership_streaks" ADD CONSTRAINT "partnership_streaks_mentee_id_users_id_fk" FOREIGN KEY ("mentee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "partnership_week_progress" ADD CONSTRAINT "partnership_week_progress_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_activities" ADD CONSTRAINT "streak_activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_activities" ADD CONSTRAINT "streak_activities_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_achievements" ADD CONSTRAINT "streak_achievements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_achievements" ADD CONSTRAINT "streak_achievements_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_notification_settings" ADD CONSTRAINT "streak_notification_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_notification_dispatches" ADD CONSTRAINT "streak_notification_dispatches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "streak_notification_dispatches" ADD CONSTRAINT "streak_notification_dispatches_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partnership_streaks_mentor_idx" ON "partnership_streaks" USING btree ("mentor_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partnership_streaks_mentee_idx" ON "partnership_streaks" USING btree ("mentee_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_partnership_week_mentorship_date" ON "partnership_week_progress" USING btree ("mentorship_id","week_start_date");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_individual_streak_achievement" ON "streak_achievements" USING btree ("user_id","milestone_key") WHERE "streak_achievements"."scope" = 'individual';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_partnership_streak_achievement" ON "streak_achievements" USING btree ("mentorship_id","user_id","milestone_key") WHERE "streak_achievements"."scope" = 'partnership';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "streak_activities_user_scope_period_idx" ON "streak_activities" USING btree ("user_id","scope","period_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "streak_activities_mentorship_period_idx" ON "streak_activities" USING btree ("mentorship_id","period_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "streak_notif_dispatch_user_idx" ON "streak_notification_dispatches" USING btree ("user_id","period_key");
