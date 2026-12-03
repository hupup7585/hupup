-- New plan WF-13-6 (time-limited support access) and WF-13-8 / WF-14-3 (two-step sign-in), Website-First p.9,
-- Dec 3, 2026. Additive only; every column is empty, so nothing changes until the Owner uses it with its switch on:
--  access_expires_at: the day a staff account's access ends (switch supportAccessOn, default Off).
--  totp_*: the authenticator-app second step and its one-time recovery codes, kept as hashes (switch mfaRequiredOn,
--  default Off).
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "access_expires_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_secret" text;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_enabled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_recovery_hashes" jsonb;
