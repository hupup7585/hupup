-- Price on an order by hand (new plan item 58, Abraham, Dec 2, 2026): the Owner can set an order's rentals amount by
-- hand with a reason (Owner switch, off by default). Sales tax is still worked out on it. Null = the usual price.
-- Additive only.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hand_price_cents" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hand_price_reason" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hand_price_by" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hand_price_at" timestamp with time zone;
