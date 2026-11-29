-- Abraham, Nov 29, 2026, 12:14 / 12:15 AM: remembered devices, keep this device signed in, and the sign-in report.
-- Additive only (new table, new columns with defaults); nothing is dropped or renamed.
CREATE TABLE IF NOT EXISTS "known_devices" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "device" text,
  "location" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "last_seen_at" timestamp with time zone NOT NULL DEFAULT now(),
  "removed_at" timestamp with time zone,
  "failed_logins" integer NOT NULL DEFAULT 0,
  "locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "known_devices_user_idx" ON "known_devices" ("user_id");
--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN IF NOT EXISTS "location" text;
--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN IF NOT EXISTS "kept_signed_in" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN IF NOT EXISTS "device_id" integer;
--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN IF NOT EXISTS "new_device" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "sign_ins" ADD COLUMN IF NOT EXISTS "alert_pending" boolean NOT NULL DEFAULT false;
