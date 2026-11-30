-- Text auto-replies (Nov 30, 2026, 12:33 / 12:34 / 12:38 AM ET): keyword replies the Owner adds, edits, turns on and off
-- in Admin, each with its own repeat window and an optional previous keyword (chains). Additive only (a new table).
CREATE TABLE IF NOT EXISTS "sms_auto_replies" (
  "id" serial PRIMARY KEY,
  "keywords" text NOT NULL,
  "reply" text NOT NULL DEFAULT '',
  "file_id" integer,
  "enabled" boolean NOT NULL DEFAULT true,
  "is_catalog" boolean NOT NULL DEFAULT false,
  "repeat_amount" integer,
  "repeat_unit" text NOT NULL DEFAULT 'days',
  "after_reply_id" integer,
  "after_amount" integer NOT NULL DEFAULT 1,
  "after_unit" text NOT NULL DEFAULT 'hours',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_by" integer
);
