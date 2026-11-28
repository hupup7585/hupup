-- Deep check 06:00 M59 (Nov 28, 2026): migration 0075 was edited six minutes after its first commit (6418e76 added
-- "unclear_refs"). If the live database ran the first version, it never got this column. Adding it again here is safe
-- either way: IF NOT EXISTS changes nothing when the column is already there. Additive only (no drop, no rename).
ALTER TABLE "phonepay_attempts" ADD COLUMN IF NOT EXISTS "unclear_refs" text;
--> statement-breakpoint
ALTER TABLE "phonepay_attempts" ADD COLUMN IF NOT EXISTS "caller_phone" text;
--> statement-breakpoint
ALTER TABLE "phonepay_attempts" ADD COLUMN IF NOT EXISTS "sola_seen" text;
