-- New plan NP-W28..W33 (Website-First spec 3.2 F and G, Dec 3, 2026): website inquiries. A lead only: never an order,
-- never a hold. Every submission is kept (duplicates point at the first one). Additive only.
CREATE TABLE IF NOT EXISTS "website_inquiries" (
  "id" serial PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "status" text DEFAULT 'new' NOT NULL,
  "name" text NOT NULL,
  "phone" text NOT NULL,
  "email" text,
  "event_date" date,
  "town" text,
  "address" text,
  "interest" text,
  "message" text,
  "callback_time" text,
  "org_name" text,
  "attendance" integer,
  "po_required" boolean DEFAULT false NOT NULL,
  "location" text,
  "order_texts_asked" boolean DEFAULT false NOT NULL,
  "promo_texts_asked" boolean DEFAULT false NOT NULL,
  "consent_words" text,
  "source_page" text,
  "ip" text,
  "user_agent" text,
  "duplicate_of" integer,
  "customer_id" integer,
  "assigned_to" integer,
  "staff_notes" text DEFAULT '' NOT NULL,
  "history" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "website_inquiries_phone_idx" ON "website_inquiries" ("phone");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "website_inquiries_status_idx" ON "website_inquiries" ("status", "created_at");
--> statement-breakpoint
-- the saved Secretary role gets Website Inquiries (Owner and Secretary, as decided); add only, nothing removed
UPDATE "staff_roles" SET "perms" = array_append("perms", '/admin/inquiries') WHERE "preset" = 'secretary' AND NOT ('/admin/inquiries' = ANY("perms"));
