# CR-4: Plan for RESTRICT on Order History (Not Built)

Plan item CR-4 (Complete Rental p6 §4.1: "foreign keys protect financial and rental history; archive instead of
delete"). Written Dec 3, 2026 by Main. Under Abraham's rules of Dec 3, 2026, 1:39 PM ET (today's behavior stays the
default; never delete live data; every migration additive), this step changed **no** ON DELETE rule. What was built:
the archive (migration 0174, switch `orderArchiveOn`, Off) and a test of the existing delete lock (migration 0136,
switch `ordersNoDeleteOn`, Off). This document is the plan for the later step, for Abraham's approval.

## What Cascades Today

Three tables are deleted together with their order (`ON DELETE CASCADE`):

| Table | Constraint name (Postgres) | Made in |
| --- | --- | --- |
| `order_items` | `order_items_order_id_orders_id_fk` | `drizzle/0000_init.sql` |
| `order_status_history` | `order_status_history_order_id_fkey` | `drizzle/0050_order_status_history.sql` |
| `order_services` | `order_services_order_id_fkey` | `drizzle/0099_order_services.sql` |

Every other table that points at an order (`order_refunds`, `refund_requests`, `order_disputes`, `phonepay_attempts`,
`unit_bookings`, `terms_acceptances`, `messages`, `call_sessions`, `address_checks`) is already "no action": the
database refuses to delete an order that has one of them.

Nothing in the app deletes an order (checked: no `delete(schema.orders)` or `DELETE FROM orders` in `src/` or
`scripts/`). The app does delete single **lines** (`order_items`, `order_services`) when an order is edited; a RESTRICT
on the order link does not touch those deletes.

## Why It Is a Two-Step

Postgres cannot change the ON DELETE rule of an existing link in place: the constraint is dropped and added again.
`scripts/check-migrations.mjs` allows `DROP CONSTRAINT IF EXISTS` (it is used to widen checks), but the change still
makes the database refuse something the live code could do, so it is marked two-step and goes live only after step 1.

## Step 1 (Code Only, One Deploy)

1. Confirm again that no code path deletes an order (the search above, plus `tests/*.int.test.ts`, which delete the
   orders they create: they change to delete their lines first, or to cancel instead).
2. Run with `ordersNoDeleteOn` on for at least one full week on the live site. With it on, the trigger already refuses
   every order delete, so any hidden delete path shows up as an error in System Status before step 2 makes it
   permanent.
3. Check the live database for orphans that would stop step 2's validation (there should be none, because the links
   exist today):
   `SELECT count(*) FROM order_items i LEFT JOIN orders o ON o.id = i.order_id WHERE o.id IS NULL;` (and the same for
   `order_services` and `order_status_history`).

## Step 2 (The Migration, Next Free Number, After Step 1 Is Live)

One file, with the two-step marker so `check-migrations` lets it through:

```sql
-- two-step: CR-4. No code deletes orders (step 1 live since <date>, ordersNoDeleteOn on since <date>).
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_restrict" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT NOT VALID;
--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "order_items_order_id_orders_id_fk";
--> statement-breakpoint
ALTER TABLE "order_items" VALIDATE CONSTRAINT "order_items_order_id_restrict";
--> statement-breakpoint
-- the same three statements for order_services (order_services_order_id_fkey) and
-- order_status_history (order_status_history_order_id_fkey)
```

- `NOT VALID` then `VALIDATE` keeps the lock on the table short (the check of existing rows does not block writes).
- No row is changed or deleted. The new link is added before the old one is dropped, so there is never a moment
  without a link.
- `src/lib/db/schema.ts` changes `onDelete: "cascade"` to `onDelete: "restrict"` for `orderItems` in the same commit
  (the other two are not declared in the schema file).
- Undo, if ever needed: the same pattern back to `ON DELETE CASCADE`, also marked two-step.

## What It Would Block

- **Deleting any order.** Every order has at least one status history row (the database writes one when the order is
  made), so after step 2 no order can be deleted at all, whether `ordersNoDeleteOn` is on or off. Cancel or archive
  instead.
- **Emptying the orders table** (`TRUNCATE orders` without `CASCADE`): refused.
- **Test clean-up** that deletes orders: the integration tests listed in step 1 must delete lines first.
- **A future clean-up job** for abandoned phone carts that deletes them: not possible; they stay as Cancelled (today
  they are kept anyway, and hidden from All Orders).

It would **not** block: editing an order's items or services (single line deletes), cancelling, archiving, refunds,
or any report.

## Question for Abraham

Approve step 1 (turn on `ordersNoDeleteOn` for a week), then step 2? Until then, `ordersNoDeleteOn` alone already
refuses every order delete when he turns it on.
