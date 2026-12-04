-- Website W1 and W3 (Abraham, Dec 4, 2026). Add-only; both tables start empty; nothing existing is changed.
-- W1 (deliveryTrackLocationOn, Off): the driver's last shared location for a delivery on the way (kept for the day only).
CREATE TABLE IF NOT EXISTS "driver_locations" (
  "id" serial PRIMARY KEY,
  "order_id" integer NOT NULL,
  "user_id" integer,
  "lat" double precision NOT NULL,
  "lng" double precision NOT NULL,
  "accuracy_m" integer,
  "at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "driver_locations_order_idx" ON "driver_locations" ("order_id", "at");
--> statement-breakpoint
-- W3 (siteGiftCardsOn, Off): a gift card bought on the website; the card is issued only after Sola approves the payment.
CREATE TABLE IF NOT EXISTS "gift_card_sales" (
  "id" serial PRIMARY KEY,
  "cents" integer NOT NULL,
  "buyer_name" text NOT NULL,
  "buyer_email" text,
  "buyer_phone" text,
  "to_name" text,
  "to_email" text,
  "to_phone" text,
  "message" text,
  "send_by" text NOT NULL DEFAULT 'email',
  "status" text NOT NULL DEFAULT 'waiting',
  "sola_ref" text,
  "gift_card_id" integer,
  "sent_at" timestamp with time zone,
  "paid_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gift_card_sales_ref_idx" ON "gift_card_sales" ("sola_ref");
