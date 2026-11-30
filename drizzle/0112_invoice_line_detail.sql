-- Invoice design (Abraham, Nov 29, 2026, 12:23-12:56 AM ET + D7, final): each invoice line can carry a sub-line (its
-- date, or "{date} - Second day (50% off)") and its kind (item, second_day, delivery), so the delivery line shows in the
-- totals. Additive only (two new columns).
ALTER TABLE "book_invoice_lines" ADD COLUMN IF NOT EXISTS "detail" text;
--> statement-breakpoint
ALTER TABLE "book_invoice_lines" ADD COLUMN IF NOT EXISTS "line_kind" text;
