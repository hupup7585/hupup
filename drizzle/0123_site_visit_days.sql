-- Deep check W-09 (Dec 2, 2026): website visit numbers, daily totals only (no personal data, no cookies). Additive only.
CREATE TABLE IF NOT EXISTS "site_visit_days" (
  "day" date NOT NULL,
  "kind" text NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "site_visit_days_pk" PRIMARY KEY ("day", "kind")
);
