-- Deep check W-04 (Dec 2, 2026): "Make a new link (old one stops working)" on an invoice. 0 = today's link. Additive only.
ALTER TABLE "book_invoices" ADD COLUMN IF NOT EXISTS "link_version" integer DEFAULT 0 NOT NULL;
