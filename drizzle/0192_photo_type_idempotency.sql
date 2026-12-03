-- Main proof (Dec 3, 2026), backend only, for the future staff and driver app (Employee/Driver App p4 §10, p5 §14;
-- Complete Rental p12 §12): rows CR-B105, ED-18 and ED-25.
-- 1. A delivery photo's type (delivery, setup, pickup, damage, condition) and the upload id the phone sends, so an
--    upload sent twice (bad signal) is saved once. Both start empty; every photo today keeps working as it is.
-- 2. One-time keys for staff app calls that change something: a repeated key gets the first answer back and is never
--    recorded twice. Empty to start; used only while the Owner's switch apiOfflineSyncOn is on.
-- Additive only: two new nullable columns, one partial unique index and one new table. Nothing is changed or removed.
ALTER TABLE "delivery_photos" ADD COLUMN IF NOT EXISTS "photo_type" text;
--> statement-breakpoint
ALTER TABLE "delivery_photos" ADD COLUMN IF NOT EXISTS "client_upload_id" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_photos_client_upload_idx" ON "delivery_photos" ("client_upload_id") WHERE "client_upload_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_idempotency" (
  "key" text PRIMARY KEY,
  "user_id" integer,
  "route" text NOT NULL,
  "request_hash" text NOT NULL,
  "status" integer NOT NULL,
  "response" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
