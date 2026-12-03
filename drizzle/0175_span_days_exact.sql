-- New plan CR-5 (Complete Rental p6 §4.1, plan item 34; Dec 3, 2026): money is never worked out from a floating-point
-- number. span_days (real) stays as it is and is still written; this exact copy beside it (two decimals, for example
-- 1.50) is written and read only while the Owner's switch fractionalSpanOn (app_settings, default Off) is on.
-- Additive only: one new empty column; span_days is not changed (a TYPE change is refused by check-migrations).
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "span_days_exact" numeric(5, 2);
