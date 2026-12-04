-- New plan, Abraham's list of Dec 3, 2026 2:52 PM ET (Admin, documents WF-168 CR-B107 CR-B108 CR-B125 A388-A412 A437
-- A438 A340-A342 A299 A578): the Owner's document templates (contracts, waivers, others) and each document made from
-- one (its exact words kept, signatures, initials, countersignature, paper copies). New empty tables, nothing else
-- changed. Read only while the Admin switch signDocsOn is on. Nothing is ever deleted: templates and documents are
-- taken off the list or voided.
CREATE TABLE IF NOT EXISTS "doc_templates" (
  "id" serial PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "name" text NOT NULL,
  "sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "options" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "link_token" text,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "signed_docs" (
  "id" serial PRIMARY KEY NOT NULL,
  "template_id" integer NOT NULL,
  "template_version" integer NOT NULL,
  "order_id" integer,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "content_hash" text NOT NULL,
  "token" text NOT NULL,
  "status" text DEFAULT 'waiting' NOT NULL,
  "signer_name" text,
  "signer_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "signed_at" timestamp with time zone,
  "signed_how" text,
  "countersigned_by" integer,
  "countersigned_at" timestamp with time zone,
  "paper_received_at" timestamp with time zone,
  "paper_note" text,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "voided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "signed_docs_token_idx" ON "signed_docs" ("token");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "signed_docs_order_idx" ON "signed_docs" ("order_id");
