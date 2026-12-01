-- The Services list (Abraham, Nov 30, 2026, 10:38 PM ET): services the Owner adds to orders, with a price, taxable
-- yes or no, and on or off. Additive only: a new table, nothing existing changes. Starts empty.
CREATE TABLE IF NOT EXISTS "service_catalog" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL,
  "price_cents" integer NOT NULL,
  "taxable" boolean NOT NULL DEFAULT true,
  "active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
