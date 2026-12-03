-- Deep check W-03 (Dec 2, 2026; Abraham's decision Nov 30, 2026, 4:09 PM ET): order emails (customer and owner) asked to
-- go out during Shabbos or Yom Tov are kept here, whole (files, button, summary card), and sent right after it ends.
-- Additive only.
CREATE TABLE IF NOT EXISTS "held_emails" (
  "id" serial PRIMARY KEY NOT NULL,
  "to_address" text NOT NULL,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "opts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "hold_kind" text NOT NULL,
  "send_at" timestamp with time zone NOT NULL,
  "claimed_at" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "tries" integer DEFAULT 0 NOT NULL,
  "error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "held_emails_due_idx" ON "held_emails" ("send_at") WHERE "sent_at" IS NULL;
