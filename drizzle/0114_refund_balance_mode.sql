-- Decision 88 / D17 (Abraham, Nov 30, 2026, 9:14 PM ET): a refund on a booking that stays booked is either final (as
-- before, the default) or added back to the balance due, so Charge card now collects it again. Additive only: the
-- choice is kept on the refund row ('final' for every refund made before), and the order keeps the sum added back.
ALTER TABLE "order_refunds" ADD COLUMN IF NOT EXISTS "balance_mode" text NOT NULL DEFAULT 'final';
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refund_due_again_cents" integer NOT NULL DEFAULT 0;
