-- Books deep check B-44 (Dec 3, 2026): equipment sold or thrown away: the date, the amount received (0 when thrown
-- away) and a note. Depreciation stops in that month; the gain or loss shows in that year's list.
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "disposed_on" date;
--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "disposed_cents" integer;
--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "disposal_note" text;
