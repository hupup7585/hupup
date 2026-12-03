-- New plan WF-8 / CA-1 / ED-1 (Abraham, Dec 3, 2026, 1:39 PM ET): staff keys for the /api/v1/staff contract. One key
-- belongs to one staff member, has a kind (office or delivery) and a list of what it may do, and is kept only as a
-- hash (the key itself is shown once, when it is made). Revoked keys are kept on record (revoked_at), never deleted.
-- Used only while the Owner's switch apiV1On (app_settings, default Off) is on. Starts empty; no data changed.
CREATE TABLE IF NOT EXISTS "staff_api_keys" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL,
  "label" text NOT NULL,
  "kind" text NOT NULL DEFAULT 'delivery',
  "scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "key_prefix" text NOT NULL,
  "key_hash" text NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_used_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "revoked_by" integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "staff_api_keys_hash_idx" ON "staff_api_keys" ("key_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_api_keys_user_idx" ON "staff_api_keys" ("user_id");
