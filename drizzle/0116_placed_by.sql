-- Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): who made an order in Admin, saved when it is made. Additive only.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "created_by_staff_id" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "created_by_role" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "created_by_name" text;
--> statement-breakpoint
-- Backfill (rule 3): New booking already logged who made the order in these records, written in the same step as the
-- order: card billing, cash or check taken, put on hold, tax exempt (audit log "at: new booking"; no user = the Owner's
-- own sign-in), and the payment link text it sent (within 2 minutes of the order). Orders with none of these stay
-- empty and show "Not recorded (before Nov 30, 2026)".
UPDATE "orders" o SET "created_by_staff_id" = a."user_id", "created_by_role" = coalesce(u."role", 'owner'), "created_by_name" = u."name"
FROM (
  SELECT DISTINCT ON (entity_id) entity_id, user_id FROM "audit_log"
  WHERE entity_type = 'order' AND action IN ('order.card_billing', 'order.payment_recorded', 'order.staff_hold', 'order.tax_exempt') AND after->>'at' = 'new booking'
  ORDER BY entity_id, created_at
) a
LEFT JOIN "admin_users" u ON u."id" = a."user_id"
WHERE o."channel" = 'POS' AND o."created_by_role" IS NULL AND a.entity_id = o."id"::text;
--> statement-breakpoint
UPDATE "orders" o SET "created_by_staff_id" = m."user_id", "created_by_role" = u."role", "created_by_name" = u."name"
FROM "messages" m JOIN "admin_users" u ON u."id" = m."user_id"
WHERE o."channel" = 'POS' AND o."created_by_role" IS NULL AND m."order_id" = o."id" AND m."event" = 'staff_payment_link'
  AND m."created_at" BETWEEN o."created_at" AND o."created_at" + interval '2 minutes';
