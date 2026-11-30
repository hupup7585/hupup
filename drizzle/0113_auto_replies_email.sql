-- Automatic Replies (Abraham, Nov 30, 2026, 12:47 PM ET): one list for text AND email replies. Additive only: new
-- columns on sms_auto_replies with defaults that keep every existing text reply exactly as it is (channel 'sms', always
-- active, its words already approved).
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "channel" text NOT NULL DEFAULT 'sms';
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "email_match" text NOT NULL DEFAULT 'subject';
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "email_subject" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "active_hours" text NOT NULL DEFAULT 'always';
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "approved_text" text;
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "sms_auto_replies" ADD COLUMN IF NOT EXISTS "approved_by" integer;
--> statement-breakpoint
-- the replies the Owner made before this page: their words count as approved (nothing changes for them)
UPDATE "sms_auto_replies" SET "approved_text" = "reply", "approved_at" = "updated_at" WHERE "approved_text" IS NULL;
