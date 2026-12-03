-- New plan, Abraham's list of Dec 3, 2026 2:52 PM ET (Admin group D): customer profile extras (tags, own fields,
-- referred by, block with reason, ID on file note, checklist), files on an order or a customer, a staff-only notes
-- thread per order, and order extras (coordinator, lost, checklist, archive, lines kept off the invoice). New empty
-- tables only, no existing data changed. Each is read only while its Admin switch is on (all Off).
CREATE TABLE IF NOT EXISTS "customer_profiles" (
  "customer_id" integer PRIMARY KEY NOT NULL,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "referred_by" text,
  "blocked_at" timestamp with time zone,
  "blocked_reason" text,
  "blocked_by" integer,
  "id_on_file" text,
  "checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "record_files" (
  "id" serial PRIMARY KEY NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" integer NOT NULL,
  "r2_key" text NOT NULL,
  "name" text NOT NULL,
  "content_type" text,
  "size_bytes" integer,
  "reuse" boolean DEFAULT false NOT NULL,
  "source" text DEFAULT 'upload' NOT NULL,
  "uploaded_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "removed_at" timestamp with time zone,
  "removed_by" integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "record_files_entity_idx" ON "record_files" ("entity_type", "entity_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "order_notes_thread" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" integer NOT NULL,
  "user_id" integer,
  "body" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_notes_thread_order_idx" ON "order_notes_thread" ("order_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "order_extras" (
  "order_id" integer PRIMARY KEY NOT NULL,
  "coordinator_id" integer,
  "project" text,
  "lost_at" timestamp with time zone,
  "lost_reason" text,
  "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "archived_at" timestamp with time zone,
  "archived_by" integer,
  "off_invoice_lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "hide_group" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
