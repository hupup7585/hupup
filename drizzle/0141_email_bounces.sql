-- Phase 1 item O47 (Website-First p8 §9 "bounce/complaint handling and suppression"; Complete Rental System p12 §11.3,
-- p15 §18; checklist 509): Resend's delivery notices (delivered, bounced, complained, delayed) for each email. Kept,
-- never deleted; an address is taken off the problem list by a "cleared" line, not by deleting. Additive only.
CREATE TABLE IF NOT EXISTS "email_events" (
  "id" serial PRIMARY KEY,
  "at" timestamp with time zone NOT NULL DEFAULT now(),
  "notice_id" text NOT NULL,
  "type" text NOT NULL,
  "email" text NOT NULL,
  "subject" text,
  "detail" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_events_notice_idx" ON "email_events" ("notice_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_events_email_idx" ON "email_events" ("email", "at");
