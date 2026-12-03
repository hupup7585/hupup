-- New plan WF-8-2 / WF-8-6 (Website-First p.7, Dec 3, 2026): the Owner's list of vehicles (name, how many items it can
-- carry in a day, on or off) and, on each order, the vehicle and the helper for the delivery and the pickup. Used only
-- while the Owner's switch vehiclesOn (app_settings, default Off) is on. New columns are empty; no data changed.
CREATE TABLE IF NOT EXISTS "vehicles" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL,
  "capacity" integer,
  "active" boolean NOT NULL DEFAULT true,
  "notes" text,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "vehicles_capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vehicles_name_lower_idx" ON "vehicles" (lower("name"));
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_vehicle_id" integer REFERENCES "vehicles"("id");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "pickup_vehicle_id" integer REFERENCES "vehicles"("id");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_helper_id" integer REFERENCES "admin_users"("id");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "pickup_helper_id" integer REFERENCES "admin_users"("id");
