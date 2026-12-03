-- Phase 1 item O4 (Complete Rental System p15, checklist 602-603): two-step sign-in with an authenticator app.
-- Used only when the setting signInSecondStep is not "off" (off by default). Additive only.
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_secret_enc" text;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_on_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "recovery_hashes" jsonb;
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN IF NOT EXISTS "second_step_pending" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN IF NOT EXISTS "second_step_tries" integer DEFAULT 0 NOT NULL;
