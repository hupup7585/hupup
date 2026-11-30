-- Decision 13 part 4 (Nov 30, 2026, 10:44 PM ET): every order gets an editable "Delivery info" field for the
-- delivery team. Additive only (one new column); nothing is dropped or renamed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_info" text;
