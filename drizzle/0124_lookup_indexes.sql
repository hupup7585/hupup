-- O-18 (deep check, Dec 2, 2026): indexes for common lookups. Additive only (works with the code before it).
CREATE INDEX IF NOT EXISTS "orders_customer_idx" ON "orders" ("customer_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_pickup_date_idx" ON "orders" ("pickup_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "book_entries_ref_idx" ON "book_entries" ("ref");
--> statement-breakpoint
-- The database itself refuses the same Sola payment booked twice as automatic income on one order. Made only when no
-- such double is there already (a double on the live books is never changed or deleted: the index then waits, and the
-- next migration run tries again).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "book_entries" WHERE "source" = 'auto' AND "kind" = 'income' AND "ref" IS NOT NULL
    GROUP BY "order_id", "ref" HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "book_entries_auto_payment_once" ON "book_entries" ("order_id", "ref") WHERE "source" = 'auto' AND "kind" = 'income' AND "ref" IS NOT NULL;
  ELSE
    RAISE NOTICE 'book_entries_auto_payment_once not made: a payment is booked twice already (see Books)';
  END IF;
END $$;
