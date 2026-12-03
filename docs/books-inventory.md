# Books Inventory (Books Spec P0-9, P0-10, P0-12; Dec 3, 2026)

What the Books section is, where its money comes from and goes, who can do what, and how a bad change is undone.
Kept with the code; update it when a Books screen, permission or money path changes.

## Screens (Admin, Bookkeeping)

| Tab | What it is for |
|---|---|
| Overview | Reminders (bills, invoices, sales tax, paid service renewals), balances due this week, money still to collect, order totals check. Behind switches: money dashboard, money exceptions and daily reconciliation. |
| Income, Expenses, Ledger | Money in and out, every entry kept; corrections are new entries, never edits or deletes. |
| Invoices, Bills | Invoices, quotes and credit notes; bills from vendors and their payments. |
| Payments, Processor, Stripe | Payments by way of paying; card processor batches, fees and payouts. |
| Bank | Bank and card statement lines (CSV; OFX and QFX behind a switch), matching, match suggestions and statement reconciliation (behind switches). |
| Refunds | Refunds, refund requests waiting for the Owner, chargebacks. |
| Tax | Sales tax by period and county, tax-exempt sales. |
| Equipment, Mileage, People | Equipment bought and depreciation list, mileage log, 1099 people. |
| GL | Chart of accounts and journal (double entry). |
| Reports | All reports, with Excel, CSV and print (PDF); the plan reports each behind its own switch. |
| Settings | Books numbers, Books Options (every open choice, today's behavior first), expense categories, paid services, Bookkeeper role, locks. |

Files: `src/app/admin/(app)/bookkeeping/*`, libraries `src/lib/books*.ts`, `src/lib/gl.ts`, `src/lib/money-*.ts`,
`src/lib/refund-requests.ts`, `src/lib/paid-services.ts`. Downloads: `/api/admin/books/export`, `/year-end`,
`/files-backup`, `/admin/bookkeeping/files/[id]`.

## Data flow

1. A booking is paid (phone line, website, Admin) and Payments records the payment on the order.
2. The payment is written to the books as an income entry (rentals, delivery, services, tips and sales tax apart).
3. Refunds: written as refund entries; sent only through the refund paths below.
4. The card processor's batches, fees and payouts are read in; bank statement lines are uploaded by hand.
5. Matching links bank lines to entries; reconciliation closes a statement period (Owner approves any difference).
6. Reports and the accountant's files (QuickBooks CSV, IIF, journal; year-end package) are read from the entries.

## Integrations and connected services

| Service | Use in Books | Money it can move |
|---|---|---|
| Sola Payments | Card payments and refunds (through Payments) | Refunds only through the paths below |
| Stripe | Older card payments, payouts read in | Refunds only through the paths below |
| Cloudflare R2 | Books files backup copy | None |
| Bank | Statement files uploaded by hand (no bank login is stored) | None |
| QuickBooks, Xero, TaxCloud | Not connected; files are downloaded by hand | None |

Every paid or possibly paid service is listed in Bookkeeping, Settings, Paid Services (behind its switch).

## Every automated money function

There is none. Nothing in the system charges, refunds, pays a bill, transfers or renews by itself. The only places
that can send a refund or charge a card (checked by `tests/books-spec-p0-8-no-bypass.test.ts`):

| Place | Who | Check |
|---|---|---|
| Order page refund (`stripe-actions.ts`) | The Owner | requireOwner; anyone else sends a refund request |
| Cancel and refund (`cancel-refund-actions.ts`) | The Owner | Anyone else sends a refund request per card |
| Refund request approval (`refund-requests.ts`) | The Owner | Claimed once; a failed refund is never retried by itself |
| Saved card charge (`saved-card/actions.ts`) | The Owner, or a person given "Money and charges" | That permission |

The money guard (`src/lib/money-approval.ts`, Books Options "Money Guard", Off) adds an exact-approval check that
Payments can call before any refund or charge.

## Permissions

| Who | Books |
|---|---|
| Owner | Everything |
| Role with "Books (Bookkeeping)" | Open Books, read |
| plus "Books: add and correct entries, lock months" | Change the books |
| plus "Books: download reports" | Downloads (each logged) |
| Bookkeeper role (switch) | The three above, nothing else |
| Delivery | No Books |

Refund approval is the Owner's in every case (rule 4) unless Books Options "Refund Approval" is changed.

## Staging and rollback (P0-12)

- Every change is built on this branch with typecheck, tests and build passing, then merged to the live branch by
  the main phone session every 2 hours; the preview branch is kept in sync and is never indexed.
- A new Books feature ships behind its own Books Options switch, Off. Rolling it back is turning the switch back to
  today's choice in Bookkeeping, Settings, Books Options; no deploy is needed.
- A bad deploy is rolled back by the main session promoting the previous READY deployment on Vercel (no new
  deployment is created by hand).
- Migrations only add tables or columns; nothing is dropped, so the previous deployment still runs on the same
  database.
