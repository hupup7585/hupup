-- Books Spec (Dec 3, 2026), Phase 0: the paid services register. Approve only records the Owner's yes; nothing here
-- signs up, buys or turns a service on. The services the Books Spec names are listed (not approved).
CREATE TABLE IF NOT EXISTS "paid_services" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"plan" text DEFAULT '' NOT NULL,
	"accounts" text DEFAULT '' NOT NULL,
	"billing" text DEFAULT '' NOT NULL,
	"price" text DEFAULT '' NOT NULL,
	"monthly_cents" integer,
	"annual_cents" integer,
	"overage" text DEFAULT '' NOT NULL,
	"trial_ends" date,
	"renews_on" date,
	"renewal" text DEFAULT '' NOT NULL,
	"cancellation" text DEFAULT '' NOT NULL,
	"usage" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'listed' NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"price_seen" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "paid_services" ("name", "purpose", "plan", "billing", "price", "overage", "renewal", "cancellation")
SELECT v.* FROM (VALUES
	('Plaid', 'Read-only bank feed for Bookkeeping (Books Spec 4.1)', 'Trial for eligible new US teams, then Transactions', 'Monthly, by usage', 'Free Trial up to 10 production connections; after that the Transactions price in the Plaid dashboard', 'By usage; confirm in the Plaid dashboard', 'Trial converts only if the Owner approves', 'Disconnect in Bookkeeping and close the Plaid team'),
	('QuickBooks Online', 'Send-only export of the books (Books Spec 16)', 'QuickBooks Online subscription', 'Monthly', 'Intuit''s current price; promotional prices are not permanent', 'None stated', 'Renews monthly', 'Cancel in the Intuit account'),
	('ACH through a new provider', 'Customer bank payments (Books Spec 6)', 'Stripe ACH Direct Debit, for comparison', 'Per payment', '0.8% capped at $5.00 per payment (Stripe); compare with Sola''s own ACH price first', 'Return and dispute fees', 'None', 'Turn off in the provider'),
	('Paid receipt OCR', 'Reading receipt photos (Books Spec 8)', 'Vendor to be chosen', 'Per page or image', 'Per-page or per-image price from the vendor', 'By usage', 'None', 'Turn off in the provider'),
	('IRS IRIS', '1099 filing (Books Spec 9)', 'IRS Taxpayer Portal', 'None', 'Free; needs a Transmitter Control Code registration by the Owner', 'None', 'None', 'None')
) AS v("name", "purpose", "plan", "billing", "price", "overage", "renewal", "cancellation")
WHERE NOT EXISTS (SELECT 1 FROM "paid_services");
