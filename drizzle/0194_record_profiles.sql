-- Main proof part 1 (Dec 3, 2026): Complete Rental p5 §4 (CR-B25 customer tags, referral source, blocked status and
-- billing address; CR-B26 organization purchase order details and consolidated billing; CR-B27 venue access
-- instructions, map pin, permit and surface or power notes). One profile per customer or venue (a venue is a saved
-- address in customer_contacts), as checked JSON. Written and shown only while the Owner's switches
-- customerProfileExtrasOn, orgBillingDetailsOn and venueDetailsOn (app_settings, default Off) are on.
-- Additive only: one new empty table; nothing existing is changed.
CREATE TABLE IF NOT EXISTS "record_profiles" (
  "id" serial PRIMARY KEY NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" integer NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_by" integer,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "record_profiles_entity_idx" ON "record_profiles" USING btree ("entity_type","entity_id");
