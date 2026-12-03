-- Books Q18 (Dec 3, 2026): reports by location. The business location an entry is for, chosen only when the Owner
-- lists more than one location in Books Options (empty to start = one location, as today). Starts empty; no data changed.
ALTER TABLE "book_entries" ADD COLUMN IF NOT EXISTS "location" text;
