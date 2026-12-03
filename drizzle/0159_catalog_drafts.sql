-- New plan WF-3.3-2 (Website-First p.3, Dec 3, 2026): a draft of an item's changes, saved from Catalog with Save as
-- Draft and put live with Publish Draft (Owner). Used only while the Owner's switch catalogDraftsOn (app_settings,
-- default Off) is on. A published or discarded draft is kept with who and when. No data changed.
CREATE TABLE IF NOT EXISTS "catalog_drafts" (
  "id" serial PRIMARY KEY,
  "product_id" integer NOT NULL REFERENCES "products"("id"),
  "fields" jsonb NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "published_at" timestamp with time zone,
  "published_by" integer,
  "discarded_at" timestamp with time zone,
  "discarded_by" integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "catalog_drafts_open_idx" ON "catalog_drafts" ("product_id") WHERE "published_at" IS NULL AND "discarded_at" IS NULL;
