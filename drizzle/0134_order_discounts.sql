-- Order discounts (Abraham, Dec 2, 2026): a discount is a line on order_services named "Discount" with a negative
-- amount (zero when the $0 floor leaves nothing for it). Every other service still must be more than $0.
-- No data is changed.
ALTER TABLE "order_services" DROP CONSTRAINT IF EXISTS "order_services_amount_positive";
--> statement-breakpoint
ALTER TABLE "order_services" ADD CONSTRAINT "order_services_amount_positive" CHECK ("amount_cents" > 0 OR ("name" = 'Discount' AND "amount_cents" <= 0));
