# Books Spec Plan (Dec 3, 2026)

Source: two documents Abraham sent on Dec 3, 2026, read in full:
- "Bookkeeping System Developer Specification (REVISED)", 16 pages, dated Dec 2, 2026 (marked **D** below, with its section number).
- "Additional Bookkeeping System Requirements", 8 pages (marked **R** below, with its section number).

Rules for this plan (Abraham's BOOKS SPEC message):
- An item that already exists exactly is only regression-tested. A partly built item is finished. A new item is built in full.
- Every new feature sits behind its own Books Options switch or selector, shown in Admin, **Off to start**.
- Where a document item conflicts with something Abraham already decided, his decision stays on as the default, and the
  document's version is built beside it as a switch, Off to start (logged under Conflicts).
- Money: no money leaves the business without the Owner's express approval. Every refund needs the Owner's approval of
  that exact refund, every time. No automatic retries that could double-charge. No stored card numbers or CVV. Time
  tracking never becomes payroll by itself. All money, refund, payroll and charge features stay Off and Owner only.
- Payment processing setup and merchant accounts are not changed by this work.
- Nothing that costs money is signed up for; each one is listed with its price under Costs.
- New customer-facing words stay draft until Abraham approves the exact text.
- Testing never charges, refunds, voids or deletes live customer data.

Status key: **Exists** (built and working; regression test only), **Partly** (some of it is built; finish the rest),
**New** (not built yet), **Not code** (a document or a sign-off, written as a doc, not a feature).

## Counts

| | Items |
|---|---|
| Items in the two documents (grouped as below) | 192 |
| Already exist | 40 |
| Partly built | 81 |
| New | 62 |
| Not code (documents and sign-offs) | 9 |
| Conflicts with decided items | 7 |
| Costs needing Abraham's yes | 5 (one of them free) |

## Conflicts with decided items (logged)

| # | Document item | Abraham's decision (stays on, the default) | Document's version (built beside it, Off) |
|---|---|---|---|
| X1 | R2 and the BOOKS SPEC message, rule 4: every refund needs the Owner's approval of that exact refund; staff may only prepare a request. | Nov 30, 2026: a Secretary the Owner allowed (the "Can Refund" permission) may refund. Live refunds are still off until Abraham approves them. | Rule 4 of the BOOKS SPEC message says this one is mandatory, so the refund request flow is built and the "Can Refund" permission becomes "Can Prepare a Refund Request". Question Q1 asks Abraham to confirm; the old behavior stays available as a selector choice, Owner only. |
| X2 | D2.2 and D5: a deposit for a future event is a liability, not income, until earned (accrual recognition rule). | Today's books count money on the day it comes in (cash basis); the Deposit category (B-20) is an option. | Selector "Deposits for Future Events": today (income when received) / held as a liability until the event day / held until the event is marked done. Off to start. |
| X3 | D4 and D7: tax rates are date-effective by jurisdiction. | B4: 8.125% for every order. | Already sent to Pricing (rate by date and per-item tax class); the Books side reads whichever rate the order stored. |
| X4 | D14.2: MFA for every user and fresh re-authentication for sensitive actions. | Admin sign-in with a one-time code by text or email (the decided sign-in rules). | Option "Confirm Again Before Sensitive Books Actions": Off / a new one-time code / a typed confirmation phrase, for reopening a month, reopening a reconciliation, changing a vendor's payment details and approving a refund. |
| X5 | D3: chart of accounts import approved by the accountant. | B3: chart of accounts and opening cash are Owner only (enforced in BK-07). | Option "Accountant May Import the Chart of Accounts": Off (decided) / import as a draft for the Owner to approve. |
| X6 | D8: bill approval thresholds by amount, vendor and category. | B2: the purchase log records any expense when it is entered (no approval step). | Option "Bills Need the Owner's Approval Above": Off (decided) / an amount / an amount per category / every new vendor. |
| X7 | D12: all reports can be filtered by location and business line. | Middletown is served but never shown on the public website. | Admin-only filters; nothing about Middletown reaches the public website. Not a real conflict, logged so it stays that way. |

## Costs needing Abraham's yes (nothing signed up for)

| Service | What for | Price as the documents state it (confirm in the vendor's own dashboard before any yes) |
|---|---|---|
| Plaid | Read-only bank feed (D4.1) | Free Trial for eligible new US teams, capped at 10 production connections; after that, priced by product and usage (Transactions price shown only in the Plaid dashboard). Free fallback: bank file import (CSV, OFX, QFX), already built for CSV and finished here for OFX and QFX. |
| QuickBooks Online | Send-only export by API (D16) | Separate QuickBooks subscription (price from Intuit; promotional prices are not permanent). Free fallback: the QuickBooks CSV and IIF exports that already exist. |
| ACH through a new provider | Bank payments from customers (D6) | Stripe ACH Direct Debit 0.8%, capped at $5.00 per payment; compare with Sola's own ACH price first. Payment setup is not changed by this work. |
| Paid receipt OCR | Reading receipt photos (D8) | Per-page or per-image price from the vendor. Free fallback: manual entry from the photo (built), plus free parsing of a typed or emailed receipt's text. |
| IRS IRIS | 1099 filing (D9) | Free (IRS Taxpayer Portal). Needs a Transmitter Control Code registration by Abraham; listed so he decides. |

## Questions for Abraham (every option is built behind a switch; work goes on)

- Q1: Confirm X1: refunds always need your approval of the exact refund, and a Secretary only prepares a request?
- Q2: Deposits for future events: count them as income when received (today), or hold them until the event day?
- Q3: Bill approval above what amount, if any?
- Q4: Insurance and permit reminders: how many days before expiry (choices 90, 60, 30, 14, 7; default 30)?
- Q5: Which of the costs above, if any, may be looked at further?
- Q6: Who is the accountant (name and email) for time-limited accountant access?

## Implementation order (the documents' Section 22)

Each phase is pushed as soon as its tests pass, and goes live with main's next merge.

### Phase 0: audit and safety baseline
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P0-1 | D preface 1 to 3, R final | Central money guard: no payment, refund, transfer, bill payment, subscription or renewal runs unless an Owner approval record matches the exact action, amount, recipient and source; it stops otherwise. | Partly | New `src/lib/money-approval.ts`: single-use approval records (Owner only, exact amount and target, expiry); used by every refund path; test that every path refuses without one. |
| P0-2 | D preface 2 | Approval screen shows action, payee, amount, reason, source, date, one-time or recurring. | Partly | One approval card used by refunds and (later) bills. |
| P0-3 | D preface 2, D18 | Paid service approval screen: provider, plan, trial end, billing, price, overage, renewal, cancellation, monthly and annual cost. | New | Vendor-cost register (P0-6) with a locked "Approve" that only records the Owner's yes; it never signs up. |
| P0-4 | D preface 3 | Money-movement features disabled by default. | Exists | Regression test. |
| P0-5 | D preface 3, R1 | No stored bank passwords, full card numbers or CVV. | Exists | `assertNoCardNumber`; regression test. |
| P0-6 | D18 | Vendor-cost register: service, purpose, plan, accounts, billing cycle, price, renewal, usage, cancellation. | New | Books, Settings, "Paid Services"; Owner only; Off to start. |
| P0-7 | D18 | Usage caps and trial alerts; pause instead of overage. | New | Reminder before a trial end date in the register; no integration exists to pause yet. |
| P0-8 | D preface 3, R6 test 5 | No hidden bypass (API, webhook, admin screen, job, service account). | Partly | Test that scans every server action and route that can refund or charge for the guard. |
| P0-9 | D1 | Screen-by-screen feature inventory, data-flow diagram, integration list, permissions matrix, price sheet. | Not code | `docs/books-inventory.md`. |
| P0-10 | R7 | List of every connected service, payment permission and automated money function. | Not code | Same doc, plus an Admin page reading it. |
| P0-11 | D15 | Backups: daily, separate storage, RPO and RTO, quarterly restore test, pre-migration backup. | Partly | Books files backup exists; add the restore-test reminder (quarterly) and the RPO/RTO record in Settings. |
| P0-12 | D1 | Staging and rollback plan. | Not code | Preview branch already noindex; document the rollback. |

### Phase 1: accounting correctness
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P1-1 | D2.1 | Double-entry ledger; every posting balances. | Exists | gl.ts; regression test. |
| P1-2 | D2.1 | Unique ID, date, creator, amount, tax, account, status, documents for each event. | Exists | Regression test. |
| P1-3 | D2.1 | Posted entries never overwritten; corrections by reversing entries. | Exists | reverseEntry, reverseJournal, audit trigger; acceptance test 10. |
| P1-4 | D2.1 | Draft, pending, approved, posted, voided, reversed, reconciled, closed kept distinct. | Partly | Add reconciled and closed as shown statuses on entries. |
| P1-5 | D2.1 | Duplicate prevention by source IDs. | Exists | Regression test. |
| P1-6 | D2.1 | Transaction date and posting date. | Partly | Add a posting date (defaults to the entry date). |
| P1-7 | D2.1 | Who viewed sensitive records. | Partly | Log views of tax IDs, W-9s and bank details (option, Off). |
| P1-8 | D2.2 | Cash or accrual reporting with the method and its date shown on reports. | Partly | Method exists; show it and its effective date on every report. |
| P1-9 | D2.3 | Monthly, quarterly, annual periods; fiscal-year start month. | Partly | Fiscal start month option. |
| P1-10 | D2.3 | Closing blocks posting in that period. | Exists | book_locks; acceptance test 11. |
| P1-11 | D2.3 | Reopen with Owner re-authentication, reason, audit, Owner notice. | Partly | Reason and audit exist; add re-authentication (X4) and the notice. |
| P1-12 | D2.3 | Late bank data for a closed period flagged, not posted. | New | Bank import puts it on a Review list. |
| P1-13 | D2.3 | Close checklist: bank differences, uncleared deposits, unpaid bills, unapplied credits, tax, missing documents. | Partly | Year close exists; add a month close checklist. |
| P1-14 | D3 | Business profile: legal name, DBA, address, EIN, fiscal year, method, numbering. | Partly | Add the missing fields. |
| P1-15 | D3 | Tax IDs encrypted and masked; revealed to Owner or accountant only. | New | Encrypted column, masked display, reveal logged. |
| P1-16 | D3 | Setup wizard for opening balances (bank, cards, cash, AR, AP, assets, loans, equity). | Partly | Opening cash exists; add the rest. |
| P1-17 | D3 | Opening entries must balance before setup is marked complete. | New | Check and block. |
| P1-18 | D3 | Chart of accounts import; system accounts protected. | Partly | X5; protect system accounts. |
| P1-19 | D3 | Setup completion dashboard. | New | Card on Settings. |
| P1-20 | D4.2 | Bank import with pending/posted, dates, description, amount, account, ID. | Partly | Add pending/posted and posting date. |
| P1-21 | D4.4 | OFX and QFX import (free fallback). | New | Parser plus tests; CSV exists. |
| P1-22 | D4.2 | Match bank lines to invoices, payments, payouts, bills, transfers. | Partly | autoMatch exists; extend to bills and transfers. |
| P1-23 | D4.2 | Match confidence and reason; uncertain stays a suggestion. | New | Score and reason shown. |
| P1-24 | D4.2 | Match, Categorize, Split, Transfer, Exclude, Flag for Owner. | Partly | Add Split, Transfer and Flag. |
| P1-25 | D4.2 | A bank line never creates a second income entry. | Exists | Acceptance test 4. |
| P1-26 | D4.2 | Reviewer, decision and date in the audit. | Partly | Audit each decision. |
| P1-27 | D4.3 | Reconcile to a statement: beginning, ending, date, cleared items, difference. | Partly | bankCheck exists; add statement reconciliation. |
| P1-28 | D4.3 | Uncleared checks, deposits in transit, duplicates, missing entries. | New | Lists on the reconciliation. |
| P1-29 | D4.3 | Reconciled only at zero difference or an Owner-approved adjustment. | New | Block. |
| P1-30 | D4.3 | Permanent snapshot, statement file, who and when. | New | New table, append only. |
| P1-31 | D4.3 | View and print prior reconciliations; reopen with Owner and reason. | New | Page and print. |
| P1-32 | D4.1 | Never change a reconciled bank line by itself. | Partly | Lock reconciled lines. |
| P1-33 | D5, X2 | Deposits held as a liability until earned (recognition rule). | Partly | Selector X2. |
| P1-34 | D5 | Deposit balance by future event, customer, item; flag cancelled or moved events. | New | Report. |
| P1-35 | D6 | Gross sales, fees, refunds, chargebacks, net payout kept apart. | Exists | payoutReconciliation; acceptance test 5. |
| P1-36 | D6 | Settlement batches and the payments in each; unmatched payouts on an exception list. | Partly | Exception list. |

### Phase 2: core operations
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P2-1 | R2 | Refund request flow: staff prepare, Owner approves that exact refund (X1). | New | Refund requests table, approval card with the 8 facts, single-use approval. |
| P2-2 | R2 | The approval shows customer, original payment, amount paid, earlier refunds, proposed amount, reason, order or invoice, where it goes. | Partly | refundsFor and refundable exist; one card shows all eight. |
| P2-3 | R2, D6 | No refund over what was collected less earlier refunds; no duplicates (idempotency). | Exists | Regression test and acceptance test 9. |
| P2-4 | R2 | Refund only to the original payment. | Exists | Regression test. |
| P2-5 | D6 | Refunds above a threshold, to another method, or after a period close need the Owner. | Partly | Covered by P2-1 (every refund). |
| P2-6 | R1 | No unexpected extra charge to a customer without authorization. | Partly | Test (R6 test 2); charge paths need the customer's own checkout. |
| P2-7 | R1 | Failed or uncertain payment stops and is flagged; no automatic retry. | Exists | "unknown" refund status, payment watch; regression test. |
| P2-8 | D5 | One customer record links bookings, quotes, invoices, payments, credits, refunds, chargebacks, notes, certificates, statements. | Exists | Regression test. |
| P2-9 | D5 | Parent customer with child locations (a school district). | New | Option, Off. |
| P2-10 | D5 | Invoice from a booking pulls items, dates, delivery, discount, tax, deposit, balance. | Exists | Acceptance test 1. |
| P2-11 | D5 | Quotes: acceptance, conversion, revisions, expiry. | Partly | Quotes exist in Orders; add revision history and expiry on the Books side. |
| P2-12 | D5 | Partial invoices, milestones, credit memos, customer credits, allocations. | Done | Credit notes and overpayment credits existed; payment milestones on an issued invoice (Admin only, Books Options "Payment Milestones", Off), late ones on Overview reminders. `tests/books-spec-p2-12-milestones.test.ts`. |
| P2-13 | D5 | POS receipt fields. | Partly | Add transaction ID and remaining balance. |
| P2-14 | D5 | Invoice delivery tracking (sent, delivered if confirmed, viewed, paid, bounced, reminders). | Partly | Add viewed and bounced. |
| P2-15 | D5 | Recurring and batch invoices need a preview and approval. | Partly | Approval step. |
| P2-16 | D5 | Late fees only as a proposal with Owner approval. | Exists | booksLateFee draft; regression test. |
| P2-17 | D5 | Statements: balance-forward, open-item, transaction. | Partly | Add open-item and transaction styles. |
| P2-18 | D5 | Customer payment link on the approved processor. | Exists | Pay page; not changed. |
| P2-19 | D6 | Payment record with processor, method, reference, fees, net, status. | Exists | Regression test. |
| P2-20 | D6 | Chargeback cases: deadline, reason, evidence checklist, submission, result, fees, treatment. | Partly | Add deadline and evidence checklist. |
| P2-21 | R5 | Customer account: invoice, payments, credits, refunds, balance, due date, days overdue, status. | Partly | One account panel. |
| P2-22 | R5 | Collection notes: date, how, what, promised date, follow-up, staff, documents. | New | Notes table; Off to start. |
| P2-23 | R5 | Disputed charges: items, reason, evidence, agreement, delivery records, photos, decision. | Partly | order_disputes exists; add the rest. |
| P2-24 | R5 | Never automatically: late fees, settlements, write-offs, collection agency, concessions, legal demands. | Exists | Nothing does these; test R6 test 8. |
| P2-25 | D7 | Tax by jurisdiction, effective date, item, delivery, exemption. | Partly | X3 (Pricing). |
| P2-26 | D7 | Taxable base, rate, tax and total shown apart. | Exists | Regression test. |
| P2-27 | D7 | Exemption certificates with type, dates, review status, expiry alert. | Partly | Add expiry alert. |
| P2-28 | D7 | Tax adjustments with reason, evidence, user, approval; filed periods never overwritten. | New | Adjustment entries. |
| P2-29 | D7 | Return prep reconciles taxable, exempt, collected, credits, refunds, use tax, payments to the ledger. | Partly | Add use tax and the difference to the liability account. |
| P2-30 | D7 | Pre-filing checklist. | New | Card on Sales Tax. |
| P2-31 | D7 | Filing record (period, preparer, reviewer, date, confirmation, amount, proof). | Partly | Add preparer, reviewer and proof file. |
| P2-32 | D7 | No automatic filing or payment. | Exists | Regression test. |
| P2-33 | D7 | Use tax on purchases with no sales tax. | New | Flag on expenses. |
| P2-34 | D7 | Amended returns tracked without deleting the original. | New | Amendment records. |
| P2-35 | D7 note | NY: a period with no sales is still a filing obligation. | Partly | Acceptance test 15; show empty periods. |
| P2-36 | D8 | Vendor records with W-9 status, terms, default account, 1099 flag. | New | Vendors table; Off to start. |
| P2-37 | D8 | Bills with lines, tax, files, PO, partial payment, credits, balance. | Partly | Add lines and PO link. |
| P2-38 | D8 | Duplicate bill check (vendor, number, amount, date). | New | Warning. |
| P2-39 | D8, X6 | Bill approval thresholds. | New | X6. |
| P2-40 | D8 | Approval shows vendor, amount, due, files, history, changed payment details. | New | Approval card. |
| P2-41 | D8, D test 14 | Vendor payment detail change needs Owner review, re-authentication and an alert. | New | Held change. |
| P2-42 | D8 | Supplier credits linked to the original bill. | New | Credit link. |
| P2-43 | D8 | Purchase orders with their statuses; received items become bills only after review. | New | Purchase orders; Off to start. |
| P2-44 | D8 | Pass-through costs linked to a booking with markup and margin. | New | Option, Off. |
| P2-45 | D8, R3 | Staff reimbursement requests with approval; never paid by itself. | New | Requests; Off; no payout. |
| P2-46 | D8 | No automatic bill payment or reimbursement payout. | Exists | Nothing pays bills; regression test. |
| P2-47 | D8 | Receipt by phone photo or upload; original kept; OCR suggestion with a person confirming. | Done | Files existed; Paste Receipt Text on Expenses (Books Options "Receipt Text Suggestion", Off) fills store, date, total and sales tax for a person to check; read in the browser, never sent. Paid picture reading (OCR) stays under Costs. `tests/books-spec-p2-47-receipt-text.test.ts`. |
| P2-48 | D9 | Contractor profile with tax classification, W-9 date, 1099 status. | Partly | Staff and 1099 tab; add fields. |
| P2-49 | D9 | W-9 encrypted, Owner and accountant only, masked, access logged. | New | Same as P1-15. |
| P2-50 | D9 | Paid amounts by year, type, processor, voids, refunds, reportable or not. | Partly | people1099; add reportable flag. |
| P2-51 | D9 | Year-end 1099 review list (missing W-9, address, duplicates, threshold). | Partly | Add the checks. |
| P2-52 | D9 | Export files and recipient copies; no direct IRS filing. | Partly | Recipient copy print. |
| P2-53 | D9 | Filing status, acceptance, correction, delivery, proof. | New | Records. |
| P2-54 | D9, R3 | Time clock: worker, in and out, breaks, job, edits and who approved; never payroll. | New | Time entries; Off to start; no pay is ever made from it. |
| P2-55 | R3 | Worker records: rates, owed, paid, payment dates and methods, year-to-date. | Partly | staff_rates exists; add owed and paid view. |
| P2-56 | R3 | Payroll stays separate and Off. | Exists | Nothing runs payroll; R6 test 6. |
| P2-57 | R4 | Insurance policies with company, agent, number, coverage, limits, deductible, dates, premium, schedule, renewal, documents. | New | Insurance table; Off to start. |
| P2-58 | R4 | Insurance claims with incident, booking, equipment, photos, claim number, status, amounts, resolution. | New | Claims table. |
| P2-59 | R4, D10 | Permits, inspections, certifications, vehicle registrations, certificates with renewal dates. | New | Compliance documents table. |
| P2-60 | R4 | Reminders before expiry; never renew, buy, claim or pay by itself. | New | Daily job, held on Shabbos and Yom Tov; R6 test 7. |

### Phase 3: bank and integrations
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P3-1 | D4.1 | Plaid read-only link, only after the Owner approves the price. | New | Built to the switch, Off; no sign-up (Costs). |
| P3-2 | D4.1 | Never collect the bank password. | Exists | Regression test. |
| P3-3 | D4.1 | Tokens server side, encrypted. | New | With P3-1. |
| P3-4 | D4.1 | Account numbers masked (last four). | Partly | Bank tab. |
| P3-5 | D4.1 | Owner-only connect, reconnect, disconnect, status, with re-authentication. | New | With P3-1. |
| P3-6 | D4.1 | "Disconnect All Bank Connections" emergency button. | New | Stops sync jobs at once (R6 test 9). |
| P3-7 | D4.1, D test 8 | Webhook signatures, timestamps and replay checks. | Partly | Stripe exists; add replay window test for every webhook. |
| P3-8 | D4.1 | Duplicate connection warning. | New | With P3-1. |
| P3-9 | D4.1 | Last sync, next sync, state, safe errors. | New | With P3-1. |
| P3-10 | D4.1 | Nightly sync and Update Now, with backoff. | New | Daily job (Hobby plan), Off. |
| P3-11 | D16 | QuickBooks Online send-only, Off. | New | Built to the switch, Off; no subscription (Costs). |
| P3-12 | D16 | QuickBooks IDs, sync status, retries without duplicates, conflict report. | New | With P3-11. |
| P3-13 | D16 | Spreadsheet import with preview, mapping, validation, duplicates, errors, rollback. | Partly | Preview exists; add rollback. |
| P3-14 | D16 | Full export (ledger, accounts, customers, vendors, invoices, payments, bills, tax, assets, reconciliations, files). | Partly | Add the missing tables. |
| P3-15 | D16 | CSV, Excel and PDF exports without QuickBooks. | Exists | Regression test. |
| P3-16 | D12 | Scheduled report emails only after the Owner sets them. | Done | Books Options "Scheduled Report Emails" (empty = none): each report weekly or monthly as Excel to the Owner, once per period, never on Shabbos or Yom Tov; one line in the daily job. `tests/books-spec-p3-16-report-emails.test.ts`. |
| P3-17 | D6 | ACH comparison before any new provider. | Not code | Costs table; payment setup unchanged. |
| P3-18 | D8 | Paid OCR. | Not code | Costs table only. |

### Phase 4: rental intelligence
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P4-1 | D10 | Each rental item with asset ID, category, cost, life, method, serial, condition, location, status. | Partly | book_equipment; add the missing fields. |
| P4-2 | D10 | Booking linked to items, dates, venue, staff. | Exists | Regression test. |
| P4-3 | D10 | Costs by booking and item (labor, delivery, fuel, repair, cleaning, fees). | Partly | Profit by booking report. |
| P4-4 | D10 | Item utilization (available, booked, blocked, cancelled, count). | Partly | Finish. |
| P4-5 | D10 | Payback per item with assumptions shown. | Partly | Finish. |
| P4-6 | D10 | Damage deposit as a refundable liability with inspection and deductions (Owner approves any deduction). | New | Off to start. |
| P4-7 | D10 | Damage and incident record. | New | Shared with P2-58. |
| P4-8 | D10 | Rain or weather cancellation record (no automatic refund). | Partly | Record fields. |
| P4-9 | D10 | Repair and maintenance log per item with return-to-service approval. | Partly | unit_status_history; add parts, labor, cost. |
| P4-10 | D10 | Delivery route costing (estimates until reviewed). | Partly | Mileage exists; add review status. |
| P4-11 | D10 | Vehicle cost per mile without double counting. | New | Report. |
| P4-12 | D10 | Profit by item, category, business line, location, customer, booking, staff, channel, promotion, season. | Done | Profit By card on Reports (Books Options "Profit By", Off): customer, channel, who placed it, offer, season, item category (the business line); by item is By Item, by booking is Profit per Event; location waits for Q18 (P5-29). `tests/books-spec-p4-12-profit-by.test.ts`. |
| P4-13 | D10 | List price against price charged, discounts, promo codes, add-ons. | Partly | discountsGiven; add list price. |
| P4-14 | D10 | Jewish calendar season labels for reports. | Partly | Season filter. |
| P4-15 | D10 | End-of-day cash count with over or short and a supervisor review. | New | Off to start. |
| P4-16 | D11 | Consumable supplies kept apart from rental equipment. | New | Supplies list. |
| P4-17 | D11 | Stock on hand, reserved, reorder point, low-stock alert, damaged, adjustments. | New | With P4-16. |
| P4-18 | D11 | No negative stock without an Owner override and reason. | New | With P4-16. |
| P4-19 | D11 | Fixed assets: invoice, in-service date, salvage, life, method, accumulated depreciation. | Partly | Add salvage and in-service date. |
| P4-20 | D11 | Depreciation method and life never changed by themselves. | Exists | Regression test. |
| P4-21 | D11 | Book value, depreciation, asset register export. | Exists | Regression test. |
| P4-22 | D11 | Disposals with proceeds and gain or loss. | Exists | Regression test. |

### Phase 5: planning and polish
| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| P5-1 | D12 | Core reports (P&L, balance sheet, cash flow, trial balance, ledger, journal, AR and AP aging, sales, expenses, tax, assets, reconciliation). | Done | The reconciliation report downloads from Reconciliations Done (Excel or CSV: each reconciliation, its lines, what was not cleared), while reconciliation is on. `tests/books-spec-p5-1-reconciliation-report.test.ts`. |
| P5-2 | D12 | Report filters for every dimension. | Done | Every report takes dates and grouping; Profit By (P4-12) adds customer, channel, staff, offer, season and category; location waits for Q18. |
| P5-3 | D12 | Drill-down from a total to its entries. | Done | Expenses by Category amounts and Cash Flow months open the Ledger filtered by the same rule as the report, with Show All Entries. `tests/books-spec-p5-3-drill-down.test.ts`. |
| P5-4 | D12 | Saved layouts; exports show time, period, basis and filters. | Partly | Add the header lines. |
| P5-5 | D12 | Month-end accountant package. | Partly | Year-end exists; add month-end. |
| P5-6 | D12 | Budgets by month, category, business line, location, with variance. | New | Off to start. |
| P5-7 | D12 | 90-day cash forecast with labeled assumptions. | New | Off to start. |
| P5-8 | D12 | Owner dashboard (cash, held deposits, unpaid invoices, bills, tax, unreconciled, free to spend). | Partly | Overview exists; add the rest. |
| P5-9 | D12 | Free-to-spend estimate, never the bank balance; assumptions and a warning. | New | Off to start. |
| P5-10 | D12 | Goals and scorecard. | New | Off to start. |
| P5-11 | D13 | Categorization helper with confidence; accept, edit or reject. | Partly | Confidence (P1-23). |
| P5-12 | D13 | Books check (duplicates, unbalanced, uncategorized, missing receipts, overdue, tax mismatches, stale bank, unusual changes). | Partly | Add the missing checks. |
| P5-13 | D13 | Recurring items make a draft first. | Partly | P2-15. |
| P5-14 | D13, D19 | Alerts (large expense, unusual refund, failed payment, bank failure, deadlines, negative forecast, vendor detail change). | Partly | Owner alerts exist; add the missing ones, Off. |
| P5-15 | D13 | AI helper rules (if ever on): filtered data, no tax IDs, cites records, never posts or pays; each helper can be turned off. | Exists | No AI helper in Books; the rule is written in the doc. |
| P5-16 | D14.1 | Roles: Owner, bookkeeper, staff and driver, accountant (time-limited). | Partly | Accountant access end date. |
| P5-17 | D14.2, X4 | Re-authentication for sensitive actions. | New | X4. |
| P5-18 | D14.2 | Sessions: expiry, idle timeout, device list, revoke all. | Partly | Device list and revoke all. |
| P5-19 | D14.2 | Server-side role checks on every action. | Exists | Acceptance test 22. |
| P5-20 | D14.2 | Owner notices on new devices, permission changes, exports, failed logins. | Partly | Add export notice. |
| P5-21 | D14.3 | Private files, signed links, type and size checks. | Exists | Acceptance test 12. |
| P5-22 | D14.3, D20 | Document retention policy; deletion only through a reviewed retention step. | New | Setting only; nothing is deleted. |
| P5-23 | D14.4 | Append-only audit; no one erases audit records. | Exists | Migration 0126 trigger. |
| P5-24 | D14.4 | Searchable audit report and evidence package. | Partly | Search and download. |
| P5-25 | D17 | Phone-friendly screens and uploads. | Partly | Check each screen at phone width. |
| P5-26 | D19 | Notification preferences, quiet hours, digest; critical security alerts never quiet. | Partly | Digest. |
| P5-27 | D20 | Fraud checks (duplicate invoices, payments, bills; unusual refunds and amounts). | Partly | Add unusual refund pattern. |
| P5-28 | D20 | Correction workflow with reason, approval, reversing entry, link to original. | Exists | B9 Correct (Owner only). |
| P5-29 | D20 | Multi-location reporting. | Parked (Q18) | One location today; a location tag waits for Abraham's answer. |
| P5-30 | D20 | Disaster export with data dictionary and file list. | New | With P3-14. |
| P5-31 | D20 | System health (integrations, jobs, failed jobs). | Exists | System status page. |
| P5-32 | D20 | Approval separation: the one who enters a high-risk bill or refund is not its only approver. | New | Option, Off. |
| P5-33 | D20 | Timestamps in New York time; original dates kept. | Exists | Regression test. |
| P5-34 | D21 | Original A to T checklist statuses after testing. | Not code | Table in `docs/books-inventory.md`. |
| P5-35 | D23 | The 24 acceptance tests. | Done (Books part) | `tests/books-spec-acceptance.test.ts`: 11, 12, 20 and 23. The other twenty are Booking, Payments, Texts and website items (sent to main). |
| P5-36 | R6 | The 9 financial security tests. | Done | `tests/books-spec-security.test.ts`: each test names its proof file; test 9 also checked directly. |
| P5-37 | R7 | Developer written confirmation (8 points). | Not code | Written after the tests pass. |
| P5-38 | D24 | Sign-off before launch. | Not code | Abraham and the accountant. |
| P5-39 | D25 | Cost reference notes. | Not code | Costs table above. |
| P5-40 | R1 | Customer checkout records payment, date, amount, customer, booking, invoice and processor number, once. | Exists | R6 test 1. |
| P5-41 | R1 | Owner approves the processor, fees, methods, deposit rules, capture timing, saved cards, extra charges. | Exists | Decided already; not changed by this work (rule 5). |
| P5-42 | R1 | Customer sees the exact amount and approves; gets a receipt. | Exists | Regression test. |
| P5-43 | R1 | Duplicate charges prevented. | Exists | Regression test. |
| P5-44 | D17 | Drivers see only their own job and expense information. | Exists | Regression test. |

---

# New Plan: Four System Documents (Dec 3, 2026)

Source: four documents Abraham sent on Dec 3, 2026, read in full:
- (1) Complete Rental System Developer Specification, 52 pages, with the 849-item checklist in Appendix A (marked **C**,
  checklist items as **A** plus their number).
- (2) Website-First Master Developer Specification, Phase 1, 12 pages (marked **W**). **This is the controlling document;
  where the documents disagree, it wins.**
- (3) Future Customer App Specification and (4) Future Employee/Driver App Specification (marked **AP**). These apps are
  not built now. Only the backend is kept clean for them.

This section lists only the items that belong to Books (accounting, bookkeeping, expenses, profitability, financial
reports). Other sections take their own items from the same files. Where an item repeats one from tonight's Books Spec
above, its plan ID (P...) is given, and the two are counted once.

Rules: the same as above. Today's setting stays on as the default; the document's version is an Admin switch, Off to
start. Money, refund and payroll features stay Off and Owner only. Nothing that costs money is signed up for. New
customer words stay draft. Building pauses on Shabbos (15 minutes before candle lighting to 10 minutes after havdalah).

## Counts (new documents)

| | Items |
|---|---|
| Books items taken from the four documents | 66 |
| Already exist | 19 |
| Partly built | 28 |
| New | 19 |
| Conflicts with decided or live items | 3 |
| Questions for Abraham | 5 |
| Costs needing Abraham's yes | 3 new (Xero, TaxCloud, and the current vendor accounts' prices to enter); QuickBooks Online already listed |

## Conflicts (logged)

| # | Document item | Decision that stays on (default) | Document's version |
|---|---|---|---|
| Y1 | W7 and C8: "high-value refunds can require owner approval" (only above an amount). | Rule 4 of tonight's BOOKS SPEC message (mandatory): the Owner approves every refund, any amount. | Not built as a switch, because a lower bar would break a mandatory money rule. Question Q7. |
| Y2 | C15 and A774: QuickBooks Online sync is the preferred accounting integration. | The current decided way: QuickBooks files (CSV, Desktop IIF, Online journal) downloaded by hand; no subscription. | Sync built behind Books Options, Off; no Intuit sign-up (Costs). |
| Y3 | A621 to A623: payroll report, sales rep commission, contractor pay split. | The BOOKS SPEC rule: time tracking never becomes payroll by itself; nothing is paid from the system. | Reports only, Off, Owner only; they never pay anyone and never send anything to a payroll provider. |

## Questions for Abraham (all options built behind switches meanwhile)

- Q7: Rule 4 (you approve every refund) stays, even though the Website-First document allows approval only above an amount. Confirm?
- Q8: Accounting software: QuickBooks Online, Xero, or downloaded files only (today)?
- Q9: Sales rep commission and contractor pay split: should these reports exist at all? If so, what percent or amount per item?
- Q10: Replacement value for the insurance report: who enters it? (A field is added per item; it is empty until filled in.)
- Q11: Phone and text usage costs: show Twilio's usage from its billing page by hand, or read it from Twilio's usage API (free API; it reads only)?

## Costs (added to the Paid Services register, none signed up for)

| Service | What for | Price |
|---|---|---|
| Xero | Accounting sync (A782) | Xero subscription at Xero's current price; the free fallback is a Xero-format CSV download. |
| TaxCloud | Outside sales tax calculation or filing (A783) | TaxCloud's current price; the free fallback is the built-in sales tax report. |
| Current vendor accounts (W17, W18) | Vercel, Neon, Twilio, Resend, Sola, Cloudflare, Google Maps | The price from each account's billing page, entered by the Owner. Listed so every paid service is in one place. |
| QuickBooks Online | Already listed above. | |

## Items (in build order: Website-First first, highest risk first)

| ID | Source | Item | Status | Work |
|---|---|---|---|---|
| N1 | W7, C8 | Refunds: staff action, reason, permission, confirm; Owner approval. | Exists | P2-1 (tonight); rule 4 is stricter (Y1). |
| N2 | W7, C8, AP | No automatic charge, refund, credit, saved-card charge or gift-card movement. | Exists | P0-1 money guard and P2-1; regression test. |
| N3 | W7, C8.1 | Daily reconciliation report: provider transactions, system payments, bank payouts, invoices. | Partly | payoutReconciliation exists; add a daily view (switch, Off). |
| N4 | W7, C8.1 | Exception list: failed payments, duplicates, mismatches, orphan transactions, chargebacks, unmatched deposits. | Partly | Books shows the list from what Payments records (switch, Off). |
| N5 | W4.1, C16 | Money dashboard: paid, partly paid, balances due, deposits, refunds waiting for approval, offline payments waiting for review, payout exceptions. | Partly | Overview card (switch, Off). |
| N6 | W12, C14 | Every paid service with cost estimate, approval date and usage. | Exists | Paid Services register (P0-6); add the current vendor accounts and Xero and TaxCloud as listed rows. |
| N7 | W17, W18 | List of all paid services and monthly or usage costs; vendor account list. | Partly | Same register. |
| N8 | W13 | Bookkeeping role: invoices, payments, expenses, reconciliation, reports; nothing more. | Partly | A ready-made Bookkeeper role choice in Staff (switch, Off). |
| N9 | W14, C17 | Audit log for exports, downloads, refunds. | Partly | Log each Books export and download. |
| N10 | W20 | Tax setup and accounting treatment reviewed by the tax professional. | Exists | The accountant tick on Books Options. |
| N11 | W11, C15 | Income, deposits, balances, refunds, credits, taxes, discounts, delivery fees, tips, provider fees, expenses, bills, payouts kept apart. | Exists | Regression test. |
| N12 | W11, C15 | Expense categories: equipment, repair, cleaning, fuel, vehicle, labor or payroll or contractor, supplies, software, telecom, advertising, insurance, rent, and the Owner's own. | Partly | Add the missing names to the category list (switch, Off: today's list stays). |
| N13 | W11, C15, A768 | Item cost and replacement value per unit; repair history. | Partly | Replacement value field; repair history read from the unit status history. |
| N14 | W11, C14 | Reports: sales, outstanding balances, tax collected, reconciliation, expenses, utilization, repeat customers, quote conversion, profitability. | Partly | Repeat customers and quote conversion are new. |
| N15 | W11, C16 | Export to CSV, XLSX and PDF with permissions. | Partly | PDF by print view where missing. |
| N16 | W11, C15 | Accounting integration optional, after Owner approval only. | Exists | Y2. |
| N17 | C15 | Vendor records, purchase orders, vendor invoices, recurring expenses, files, due dates. | Partly | P2-36, P2-43 (tonight's plan). |
| N18 | C15 | Profit by order, item and category (gross, net collected, tax, refunds, discounts, delivery, fees, labor, route, repair). | Partly | P4-3. |
| N19 | C15, A774 | QuickBooks Online sync with stable IDs, sync log, exception list; never overwrite a reconciled record. | New | P3-11, P3-12; Off; no subscription. |
| N20 | C15, A782 | Xero: invoices sent to Xero. | New | Xero-format CSV download (free), behind a switch; sync only after the Owner approves the cost. |
| N21 | C15, A783 | TaxCloud. | New | Listed under Costs only; switch shows "not connected". |
| N22 | C15 | Exports for the accountant and tax filing. | Exists | Year-end package. |
| N23 | C8.1 | Accounting-ready export with stable IDs, tax lines, discount lines, refunds, credits, fees, payout references. | Partly | Add discount and payout reference columns. |
| N24 | C16 | Business performance: revenue trends, booking count, average order value, quote conversion, repeat rate, utilization, ROI. | Partly | KPI card (switch, Off). |
| N25 | C16 | Report filters: category and item, customer type, sales rep, location, payment status, order status, town, delivery method. | Partly | P5-2. |
| N26 | C17 | Financial records kept by the accountant's retention guidance; nothing deleted by itself. | New | P5-22 (setting only). |
| N27 | A741 | Sales report with filters. | Exists | Regression test. |
| N28 | A742 | Daily revenue report. | Exists | Payments by day. |
| N29 | A743 | Status report: overdue payments, revenue per rental and per customer. | New | Report (switch, Off). |
| N30 | A744 | Custom report builder. | Exists | Custom Reports. |
| N31 | A745, A377 | Year against year and month against month charts. | New | Chart on Reports (switch, Off). |
| N32 | A746 | Items rented in a period. | Partly | Report. |
| N33 | A747 | Best-selling items chart. | Partly | Chart on income by item. |
| N34 | A748, A752 | Product performance; revenue by item and category. | Exists | Income by item and category. |
| N35 | A749 | Least-rented items. | New | Report. |
| N36 | A750 | Item utilization. | Partly | P4-4. |
| N37 | A751, A772 | ROI and simple profit per item. | Partly | P4-5. |
| N38 | A753 | Company KPIs over time. | Partly | N24. |
| N39 | A754 | Customer report: revenue, order count, average order. | New | Report (switch, Off). |
| N40 | A755 | Top towns report. | New | Report (switch, Off); Admin only (Middletown is never shown on the public website). |
| N41 | A756 | Coupon report: uses and discounts per code. | Partly | discountsGiven; group by code. |
| N42 | A757, A381 | Sales by staff member (who placed the order). | New | Report (switch, Off). |
| N43 | A758 | Delivery fees and tips report. | Partly | Totals exist in P&L; own report. |
| N44 | A759 | Sales tax report. | Exists | Regression test. |
| N45 | A760 | Tax by area. | Exists | County report. |
| N46 | A761 | Payments forecast: money expected by date. | New | Balances due by due date (switch, Off). |
| N47 | A762 | Expected revenue for a quarter (booked ahead). | New | Report (switch, Off). |
| N48 | A763 | Client activity report (payments with status). | Partly | Customer statement exists; list view. |
| N49 | A764 | Accounting reports built in. | Exists | P&L, balance sheet, cash flow, trial balance. |
| N50 | A766 | Overpaid orders list. | Partly | Overpayment entries exist; list. |
| N51 | A767 | Lost quotes left out of sales. | Exists | Quotes are never income. |
| N52 | A768 | Insurance report: equipment and replacement costs. | New | Report (switch, Off); uses N13. |
| N53 | A770 | Export orders, customers, inventory, reports. | Exists | Regression test. |
| N54 | A773 | Expense tracking and job costing per event. | New | Expenses linked to an order; profit per event (switch, Off). |
| N55 | A775 | QuickBooks Desktop. | Exists | IIF download. |
| N56 | A776 | Each item posts to a chosen income account. | Partly | Account names exist per part; add per item (switch, Off). |
| N57 | A777, A778 | Deposits, offline payments and discounts in the accounting files. | Partly | Discount lines in the QuickBooks files. |
| N58 | A779, A780 | Purchase orders and vendor expenses to accounting. | New | With N17 and N19. |
| N59 | A781 | Tax overrides in the sync. | New | With N19. |
| N60 | A784 | Sales tax rounding rules. | Exists | taxRoundPerBooking. |
| N61 | A785, A54 | Phone and text usage costs and telecom taxes view. | New | Owner-entered monthly bill lines (switch, Off); Q11. |
| N62 | A550 | Fuel and worker cost per route. | Partly | P4-10. |
| N63 | A621, A622, A623 | Payroll report, commissions, contractor pay split. | New | Reports only, Off, Owner only (Y3); never pays. |
| N64 | A633 | Staff costs per item. | New | Report from approved hours (switch, Off). |
| N65 | A829 | Location reports separate or combined. | Partly | P5-29. |
| N66 | AP (3, 4) | Future apps: the same server-side money rules; drivers never see revenue, balances, payment methods or owner reports; no refunds or charges from an app. | Exists | Server-side libraries; driver role test. Apps not built now. |

# Books Phase Plan for Abraham's Approval (Dec 3, 2026)

Written after the full detailed instructions (Part 0, Abraham's own words, Dec 2, 2026, 11:55 PM). **Nothing new from the
four documents is built until Abraham approves this phase plan.** The only piece started from them (N3/N4, the money
exceptions list and daily reconciliation view) was taken out of the branch before commit and kept aside as a patch, to
finish only after approval. Tonight's Books Spec work (approved earlier) continues as queued. No customer logins,
customer access to internal records, or online self-service booking are in this plan in any form.

Page numbers: W = Website-First Master Developer Specification; C = Complete Rental System Developer Specification;
CA = Future Customer App; EA = Future Employee and Driver App.

## Which section owns what

- Payments owns refund safeguards and reconciliation (N1 to N4). Books only shows their results in Bookkeeping, read only.
- Admin owns staff roles (N8). Books gives Admin the list of Books screens a Bookkeeper may use, and tests it.
- Main owns item and unit data (N13). Books asks Main for the cost and replacement value fields and builds the reports.
- Other owns the audit log engine (N9). Books writes a log row for each Books export and download.

## Phase 1 (Website-First; Books builds or connects)

| # | Item (plan ID) | Source | Status | Checklist | Time | Acceptance test (plain English) |
|---|---|---|---|---|---|---|
| B1 | Audit every Books export and download (N9) | W p9 | Partly | Log who, what, dates and file type for each CSV, XLSX, PDF, QuickBooks file and year-end package | 1.5 h | Download any Books file; the audit log shows a new row with your name, the report and the dates. |
| B2 | No automatic deletion of financial records (N26) | W p9, C p15 | Partly | Test that no scheduled job deletes or changes book entries, payments, refunds or reconciliations; retention setting text only | 1 h | A test runs every scheduled job and checks that no financial row was deleted. |
| B3 | Daily reconciliation and money exceptions, shown read only (N3, N4) | W p7, C p10 | Partly | Data from Payments; Books shows it on Overview behind a switch, Off; code ready (kept aside) | 1 h | Switch On: failed or unanswered refunds, waiting refund requests, open chargebacks, unmatched payouts, deposits unmatched over 7 days and orders not in the books each show with a link. Switch Off: nothing new shows. Nothing on the screen can refund or charge. |
| B4 | Money dashboard (N5) | W p5 | Partly | Overview card: paid, partly paid, balances due, deposits held, refunds waiting for the Owner, offline payments waiting for review, payout exceptions; switch, Off | 2 h | Switch On: each number matches the matching report for the same dates. |
| B5 | Paid services and costs list (N6, N7) | W p9, p11, p12 | Partly | Add rows for Vercel, Neon, Twilio, Resend, Sola, Cloudflare, Google Maps and the domain: price, free limit, overage price, account owner, approval date; prices entered by the Owner | 2 h | Each service shows; a changed price clears its approval; nothing is signed up for or changed at the vendor. |
| B6 | Bookkeeper role (N8, with Admin) | W p9 | Partly | List of Books screens and actions for the role; no refunds, charges, settings or staff screens | 2 h | Signed in as a Bookkeeper: invoices, payments, expenses, reconciliation and reports open; refund, charge, settings and staff pages are refused. |
| B7 | Expense category names (N12) | W p8, C p14 | Partly | Add the missing names behind a switch, Off; today's list stays | 1 h | Switch On: equipment, repair, cleaning, fuel, vehicle, labor, supplies, software, telecom, advertising, insurance and rent can be chosen; old entries keep their category. |
| B8 | Item cost, replacement value and repair history (N13, with Main) | W p8, W p4 | Partly | Fields on the unit (Admin only); repair history read from unit status history; never on the public website | 3 h | A unit shows its cost, replacement value and repairs in Admin; a test checks that no public page or API shows them. |
| B9 | Reports: repeat customers, quote conversion, item utilization, profitability (N14, N18, N36, N37) | W p8 to p9, C p14 | Partly | Repeat customers and quote conversion are new; utilization and profit per item finish P4-3 to P4-5; each behind a switch, Off | 6 h | With test orders, each report's totals equal a count done by hand; lost quotes never count as sales. |
| B10 | Exports CSV, XLSX and PDF with permissions (N15) | W p8 | Partly | PDF by print view where missing; only roles with report access can download | 2 h | Each report downloads in all three types; a Driver gets refused. |

Already done (no work, regression test only): N1 refunds need staff action and reason, N2 no automatic money movement
(W p1, p7), N10 tax setup reviewed by the accountant (the accountant tick, W p12), N11 income kinds kept apart (W p8),
N16 accounting integration only after approval (W p9), N22 year-end package for the accountant.

Phase 1 Books total: about 21.5 hours of work, in the order B1 to B10 (money safety first), with Shabbos pauses.

## Later phase (Complete Rental System only; checked so nothing is missed, not built now)

N17 vendors and purchase orders; N23 accounting-ready export columns; N24, N38 KPI over time; N25 report filters; N29
status report; N31 year against year charts; N32, N33, N35 items rented, best and least rented; N39 customer report; N40
top towns (Admin only); N41 coupon report; N42 sales by staff; N43 delivery fees and tips; N46 payments forecast; N47
quarter booked ahead; N48 client activity; N50 overpaid orders; N52 insurance report; N54 job costing per event; N56
income account per item; N57 discount lines in QuickBooks files; N61 phone and text costs; N62 cost per route; N64 staff
cost per item; N65 location reports. Each gets its own checklist, time and tests when that phase is planned.

## Future apps (documents 3 and 4; not built)

N66: the apps use the same server money rules; drivers never see revenue, balances, payment methods or owner reports (EA
p2, p7); no refund or charge from an app (EA p4; CA p3). Books keeps its server functions free of screen code so the apps
can read reports later without a rebuild.

## Needs Abraham's decision

Conflicts with decided items (today's setting stays; nothing changed):
- Y1: W p7 and C p10 say a high-value refund "can require" Owner approval. Decided rule 4: you approve every refund. Keep rule 4? (a) Yes, every refund (today). (b) Only above an amount you set.
- Y3: C p44 (A621 to A623) payroll report, commissions, contractor pay split. Decided: time tracking never becomes payroll. (a) No such reports (today). (b) Reports only, Owner only, never paying anyone.

Differences between the documents (not built until you choose):
- D1 Accounting software: W p9 says an integration is optional and only after your approval, naming none; C p14 and p49 name QuickBooks Online as preferred and list QuickBooks Desktop, Xero and TaxCloud. (a) Downloaded files only (today). (b) QuickBooks Online sync. (c) Xero sync.
- D2 Expense names: W p8 says "labor"; C p14 says "payroll/contractor". (a) One "Labor" category. (b) Two: "Payroll" and "Contractors".
- D3 Depreciation: C p14 adds depreciation fields if the accountant needs them; W p8 has cost and replacement value only. (a) No depreciation fields. (b) Add them for the accountant.
- D4 Report list: W p8 to p9 lists nine reports; C p44 to p49 lists many more (see Later phase). (a) Only W's nine in Phase 1 (this plan). (b) Move some later reports into Phase 1 (name them).
- D5 Daily reconciliation: W p7 compares card company, system payments and bank payouts; C p10 (8.1) also includes invoices. (a) W's three. (b) Add invoices.

Other questions:
- Q10: Who enters replacement value per item? (a) You. (b) The office staff. (c) Imported from a list you give.
- Q11: Phone and text costs: (a) typed in from the Twilio bill (free). (b) read from Twilio's usage report (free, read only).

## Costs

- Phase 1 Books build: $0. No new service, plan or paid API.
- Only if you choose an accounting sync (D1), each is a monthly subscription, never signed up for without your yes
  (third-party listed prices, Dec 2026; check the vendor page first):
  - QuickBooks Online: Simple Start $38 a month (1 user); Essentials $85 a month (3 users).
  - Xero (United States, from Oct 1, 2026): Early $27, Growing $59, Established $97 a month.
  - TaxCloud: Starter about $19 a month (usage based); Premium about $79; filing about $45 per return outside SST states.
- Current vendor accounts (Vercel, Neon, Twilio, Resend, Sola, Cloudflare, Google Maps, the domain): prices come from each billing page, entered by you in Paid Services (B5). Sola fees come from the merchant agreement (W p11).

## Phase 1 status (Dec 3, 2026; Abraham: "It should work even they have questions": open questions are parked, the rest is built, every switch Off)

| # | Done in | Switch (Bookkeeping, Settings, Books Options) | Open question parked |
|---|---|---|---|
| B1 Download log | 9d6beb59 | Always on (it only adds Activity log lines, like the report downloads since D23) | — |
| B2 No financial deletes | 061fd021 | A test only | — |
| B3 Money exceptions and daily reconciliation | 9d58a373 | Money Exceptions and Daily Reconciliation (Off) | D5: add invoices to the daily check? |
| B4 Money dashboard | 29711ca9 | Money Dashboard (Off) | — |
| B5 Vendor accounts in Paid Services | 5a79e70b | Paid Services Register (Off) | Prices: the Owner enters them from each billing page |
| B6 Bookkeeper role | 09dee45b | Bookkeeper Role (Not offered) | — |
| B7 Document expense categories | 5daa108b | Document Expense Categories (Nothing added) | D2: "Labor" (Website-First) or "Payroll" and "Contractors" (Complete Rental System): both built as choices |
| B8 Equipment value and repairs | 4108450b | Equipment Value and Repairs (Off) | Q10: who enters replacement values; D3: depreciation fields |
| B9 Repeat customers, quote conversion, utilization | b1ba8e54 | Business Reports (Off) | — |
| B10 Downloads (Excel, CSV; PDF by printing) | c3fc6c1c | Follows each report's switch | — |

## Later phase status (Dec 3, 2026; each its own Books Options switch, Off; read only; Excel and CSV)

| Item | Done in | Switch |
|---|---|---|
| N39 customers, N40 top towns (Admin only), N42 sales by staff, N32/N33/N35 items rented and least rented, N46/N47 money expected and booked ahead, N50 overpaid bookings | 5314d501 | Customers, Top Towns, Sales by Staff, Items Rented, Money Expected, Overpaid Bookings |
| N29 overdue balances, N43 delivery fees and tips, N31 year against year (simple bar chart) | bc11bdea | Overdue Balances, Delivery Fees and Tips, Year Against Year |
| N54 profit per event (costs entered with the booking number) | 64df012f | Profit per Event |
| N24/N38 business KPIs by month, N61 phone and text costs (typed-in bills) | 079518be | Business KPIs by Month, Phone and Text Costs |
| N62 delivery day costs (no rate per mile guessed) | 40e445ac | Delivery Day Costs |

Parked (not built), with the reason:
- N63 payroll, commissions, contractor pay split, and N64 staff cost per item: no time tracking exists in the system yet (Admin or Other would build it), and Y3/Q9 are open.
- N61 reading Twilio's usage report: Q11 open (typed-in bills are built).
- N57 discount lines and N23 extra columns in the QuickBooks files, N56 income account per item: they change how income is booked in the accountant's files. New question Q12: should the QuickBooks files show discounts as their own line? (a) No, as today. (b) Yes, after the accountant approves.
- Q13: Tax ID numbers (the business EIN, contractors' W-9 forms): (a) keep them with the accountant only, as today. (b) Store them here, encrypted, masked, shown to the Owner and accountant only, every view logged.
- Q14: Books files older than the years you choose: (a) keep for good, as today. (b) Delete after the Owner reviews each one.
- Q15: A credit from a supplier (money off a bill): (a) record it by hand the way the accountant says, as today. (b) Take it off the bill it belongs to in Bills (the accountant says how it posts).
- Q16: Statement words for the two new styles (P2-17, built, Off): the opening line "Balance forward" and each open invoice as "Invoice due (date)". (a) Approve these words. (b) Other words. Until then the styles are for the office only.
- Q17: The Owner's Books alerts (P5-14, built, shown on Overview): (a) shown only, as built. (b) Also emailed to you once a day (the email words need your OK).
- Q18: Reports by location (P5-29): (a) one location, as today (nothing to build). (b) A second location or storage place is coming: name it, and each booking, expense and item gets a location so every report can be shown per location or combined.
- Q19: Sola Rate and Reminders (the Sola rate and fee, reminder days, invoice terms) on Books Settings: (a) any Books staff allowed to add and correct entries may change them, as today (the opening cash stays Owner only). (b) Owner only, like the other new-plan settings (rule R6). Left as today until you answer.
- N17/N58 vendors and purchase orders, N19/N20/N59 QuickBooks Online or Xero sync: D1 open (and Books Spec P2-36, P2-43 queued).
- N41 coupon report: already in Discounts Given (per offer per month); N48 client activity: the customer statement.

## Old list status (Books Spec P0 to P5; Dec 3, 2026, updated as items land)

Each built item has its own Books Options switch, set to today's behavior to start, with tests.

| Status | Items |
|---|---|
| Built (with tests) | P0-2 to P0-12; P1-4, P1-6, P1-8, P1-11 to P1-14, P1-16 to P1-24, P1-26 to P1-34; P2-1, P2-2, P2-5, P2-9, P2-11, P2-12, P2-14, P2-17, P2-20, P2-21, P2-22, P2-23, P2-27, P2-29, P2-30, P2-31, P2-33 to P2-40, P2-43, P2-45, P2-47, P2-48, P2-50, P2-51, P2-53, P2-55, P2-57 to P2-60; P3-4, P3-13, P3-16; P4-1, P4-5 to P4-9, P4-11, P4-12, P4-14, P4-19; P4-15 to P4-18; P5-1 to P5-7, P5-9, P5-10, P5-12, P5-14, P5-22, P5-27, P5-30, P5-35 (Books part), P5-36 |
| Exists (regression tests) | P1-1, P1-2, P1-3, P1-5, P1-9, P1-10, P1-25, P1-35, P1-36; P2-3, P2-4, P2-7, P2-8, P2-10, P2-15, P2-16, P2-18, P2-19, P2-24, P2-26, P2-32, P2-46, P2-56; P3-2, P3-15; P4-2, P4-13 (tests/books-long-1-income-by-item-paid.test.ts), P4-20, P4-21, P4-22; P5-13, P5-15, P5-19, P5-21, P5-23, P5-24 (Admin, Activity), P5-28, P5-31, P5-33, P5-40 to P5-44 |
| Covered by another item | P1-7 (B1 download log); P5-17 (P1-11 typed confirmation); P2-28 (corrections with a reason, month locks, P2-34 amended returns); P2-44 and P4-3 (N54 profit per event); P4-4 (B9 item use); P4-10 (N62 delivery day costs); P5-8 (B4 money dashboard); P3-14 (P5-30 full export); P5-32 (the Owner approves every refund and large bill; journal entries already need a second person over the approval amount) |
| Not applicable | P2-41 (no vendor bank or payment details are stored) |
| Parked for Abraham | P5-29 (Q18), P1-15, P2-49, P2-52 (recipient copies are made by the accountant with the W-9s, Q13) and the P1-14 EIN (Q13: tax IDs and W-9 forms stored here or kept with the accountant; the Books Records refuse tax ID numbers meanwhile); P2-42 (Q15: how a supplier credit posts, ask the accountant); P5-22 deleting old files (Q14); P3-1, P3-3, P3-5 to P3-10 (Plaid costs money: Q5); P3-11, P3-12 (QuickBooks Online: D1); P2-54 (time clock: no time tracking was asked for); a one-time code by text (texts cost money) |
| Other sections | P2-25 tax by place, date and item (X3, Pricing); P2-13 receipt transaction number and balance left (the customer receipt is Payments' and its words are customer-facing; sent to main as FOR Payments); P5-16 time-limited accountant sign-in, P5-18, P5-20 (Admin sign-in and devices); P5-25, P5-26 (all screens) |
| Remaining, in this order | None. P5-29 is parked as Q18. |

## Deep audit (Dec 3, 2026; after the old and new lists were done)

Each fix keeps today's behavior until the Owner changes it, and has its own test.

| Rule | Fix | Test |
|---|---|---|
| Safety | Names like "constructor" are refused where a list key is looked up (profit by, chargebacks, records) | books-audit-own-keys |
| Safety | A made-up id is refused before any database lookup (cases, equipment, records, bill lines, milestones) | books-audit-own-keys |
| R1 | Chargeback proof checklist and equipment conditions are editable lists in Books Options | books-audit-editable-lists |
| R1, R7 | The Owner can add up to 10 of their own year-end close steps; the five standard steps always stay | books-audit-year-close-extra |
| R2 | Chargeback reminder days (7), exempt certificate look-ahead (30), policy and permit reminder days (30), alert look-back days (7) are fields | books-spec-p2-20, p2-27, books-audit-reminder-days |
| R6 | Undo the Last Change on Sola Rate and Reminders, A Cancelled Booking's Invoice, Towns for Sales Tax and Ledger Setup (Owner only; a locked opening cash, the accountant's approval and the money switches are not undone) | books-audit-undo-settings |
| R6 | Every Books action that changes something leaves an Activity record the audit sweep can see; the Order Totals Check record now names who pressed it, with before and after | books-audit-sweep-helpers, books-deep-b04 |
| Reliability | One scheduled report that fails to build no longer stops the other report emails | books-spec-p3-16 |
| Merge checks | Title Case, the Jobs list, the supplies index in schema.ts, labels on 27 Books fields | b17, item70, o17, o67 |

## Approved build (Abraham, Dec 3, 2026, 1:39 PM: "keeping only money, and new customer words for your yes")

Every open question is now built as a Books Options switch or list set to today's behavior (Bookkeeping, Settings,
Books Options); Abraham changes it with one click. Each has its own test.

| Question | Built | Switch (today first) | Test |
|---|---|---|---|
| Q19 Sola Rate and Reminders | bf81caa0 | Who May Change Sola Rate and Reminders: Any Books staff (today) / Owner only | books-q19-settings-who |
| D5 Invoices in the daily reconciliation | 2e2ff2e2 | Daily Reconciliation Invoices: Books, payouts and bank only (today) / Also invoices | books-d5-recon-invoices |
| Q12 Discounts as their own QuickBooks line | 5de2c847 | QuickBooks Discount Lines (accountant tick): What was paid (today) / Discount as its own line | books-q12-qb-discount-lines |
| Q17 Alerts by email | 21bd72d2 | Email the Owner's Alerts: Shown only (today) / Also emailed once a day (to the Owner only; never on Shabbos or Yom Tov) | books-q17-alerts-email |
| Q10 Who enters replacement values | 3f526734 | Who Enters Equipment Values: When a unit is added (today) / Owner as a list / Office staff as a list | books-q10-unit-values-who |
| Q15 Supplier credits | a21b9f3e | Supplier Credits on Bills (accountant tick): By hand (today) / Taken off the bill | books-q15-supplier-credits |
| Q11 Twilio usage report | 9b09b7a4 | Phone and Text Costs From Twilio: Typed-in bills (today) / Also Twilio's usage report (read only, free) | books-q11-twilio-usage |
| Q13 Tax ID numbers | e4799d95 | Tax ID Numbers: With the accountant (today) / Kept here, encrypted, Owner only, each view logged | books-q13-tax-ids |
| Q14 Old files | 4e502e1b | Remove Old Files After Review: Kept for good (today) / Owner removes one at a time, typing the word remove (record kept) | books-q14-remove-after-review |
| Y3 Pay reports | 3eb03332 | Pay Report: None (today) / Pay by Person, Owner only (never pays anyone) | books-y3-pay-report |
| Q18 Locations | 6a909aca | Locations: empty = one location (today) / a list: entries get a location, Reports By Location (migration 0177, empty column) | books-q18-locations |
| D1 Accounting sync | 780155ea | Accounting Sync: Downloaded files (today) / Preview for QuickBooks Online / Preview for Xero. Preview only | books-d1-sync-preview |
| Q5 Bank feed | f1889352 | Bank Feed: Statement files (today) / Also Plaid transactions files. No Plaid connection | books-q5-plaid-file |

Already covered, nothing new to build: D2 (Labor, or Payroll and Contractors: both choices built in B7), D3
(depreciation: the equipment list already has cost, life, yearly depreciation, book value and disposal), D4 (every later
report is built, each behind its switch).

Waiting on money (built as far as it is free; nothing signed up for):
- D1 live sync: QuickBooks Online Simple Start $38 a month or Essentials $85 a month; Xero Early $27, Growing $59 or
  Established $97 a month (listed prices, December 2026). The preview shows exactly what would be sent.
- Q5 live bank feed: Plaid, per connected account each month or a monthly plan (prices on request). Plaid files and the
  free CSV, OFX and QFX uploads already work.
- Y1 refunds under an amount without the Owner's approval: not built. The standing rule is that the Owner approves every
  refund, each time; this is a money rule for Abraham's yes.

Drafts waiting on words (office only until Abraham approves the exact text):
- Q16 the two statement styles: "Balance forward" and "Invoice due (date)".
- A cancelled booking's invoice: the three new wordings (Nothing owed, Void with a credit, Refund due) stay drafts.

## New-plan items found missing (Abraham, Dec 3, 2026, 2:52 PM ET)

The 13 Books items Hark's audit found in no plan, each built behind a Books Option set to today's behavior (Off). Commit
7cbf49dca; tests `books-new13-documents` and `books-new13-costs-gifts-tips-vendors`.

| Item | Books Option: today / new | Status |
|---|---|---|
| CR-B161 Usage report with alerts before limits | Usage Alerts: Off (today) / On: per-service monthly limit, usage typed in each month, alerts at 50, 75, 90% (Usage Alert Levels) on Overview and in the Books alerts | Built, Off |
| CR-B164 Cost approval packet | Cost Approval Packets: Not shown (today) / Shown: base fee, rate per order, free tier, cost at 100, 500 and 1,000 orders a month, overage, cancellation, privacy | Built, Off |
| CR-B165 Spend limits, live and test billing, monthly review | Usage Alerts (as CR-B161): the limit is a spend limit or a quota; each service marked Live, Test or both; the Owner marks the monthly usage review done (logged) | Built, Off |
| A100 Gift cards not taxed at sale | Gift Cards (accountant tick): Like any money in (today) / Category Gift Card Sale left out of the sales tax report, Reports shows gift cards still to be used | Built, Off |
| A435 Show or hide unit price and quantity | Document Prices and Quantities: Shown (today) / Hidden | Built, Off |
| A436 Hide item descriptions | Document Line Details: Shown (today) / Hidden | Built, Off |
| A439 Guest count and event type | Document Event Details: Not shown (today) / Shown (draft words) | Built, Off, draft |
| A440 Sender name | Document Sender: Not shown (today) / Shown (draft words) | Built, Off, draft |
| A442 Document custom fields | Document Custom Fields: none (today) / the Owner's own lines on every document, plus lines per document | Built, Off |
| A444 English, Spanish or French | Document Language: English (today) / Spanish / French (draft translations) | Built, Off, draft |
| A626 Driver and worker tips | Tip Split: Not split (today) / Evenly among the crew / To the delivery crew. A report; pays nothing | Built, Off |
| A833 Vendor contracts | Vendor Contracts: Off (today) / On: kept with dates, amount, renewal; ending within 30 days on Overview | Built, Off |
| A835 Vendor email templates | Vendor Email Templates: Off (today) / On: the Owner's own words, opened as a mail link; nothing is sent | Built, Off |

Costs: none. Nothing here buys, signs up for or turns on a paid service.

Drafts waiting on words: A439 ("Guests: {guests}", "Event: {eventType}"), A440 ("Prepared by {name}") and A444 (the
Spanish and French invoice words, listed on Settings, Document Words). They show only once Abraham writes the group
(event, sender, es, fr) in Books Options, Document Words Approved.
