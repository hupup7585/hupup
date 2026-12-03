-- New plan (Website-First p.6 "order number must be unique and never reused"; Complete spec: orders are never
-- deleted, Dec 3, 2026). With the Owner's switch "Orders can never be deleted" on (app_settings ordersNoDeleteOn =
-- true; default Off, nothing changes), the database refuses to delete an order, or to empty the orders table. Orders
-- are cancelled, never deleted. Nothing in the app deletes orders today. No data is changed.
CREATE OR REPLACE FUNCTION orders_no_delete() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app_settings WHERE key = 'ordersNoDeleteOn' AND value IN ('true'::jsonb, '"true"'::jsonb)) THEN
    RAISE EXCEPTION 'Orders are never deleted (switch "Orders can never be deleted" is on). Cancel the order instead.';
  END IF;
  RETURN CASE WHEN TG_OP = 'TRUNCATE' THEN NULL ELSE OLD END;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS orders_no_delete ON "orders";
--> statement-breakpoint
CREATE TRIGGER orders_no_delete BEFORE DELETE ON "orders" FOR EACH ROW EXECUTE FUNCTION orders_no_delete();
--> statement-breakpoint
DROP TRIGGER IF EXISTS orders_no_truncate ON "orders";
--> statement-breakpoint
CREATE TRIGGER orders_no_truncate BEFORE TRUNCATE ON "orders" FOR EACH STATEMENT EXECUTE FUNCTION orders_no_delete();
