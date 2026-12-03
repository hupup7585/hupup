# Data Dictionary

Plan item CR-19. Written by hand from `src/lib/db/schema.ts` and the migrations in `drizzle/` as they are on
Dec 3, 2026. It explains what each table is for. For the full, always-current column list (every column, type,
default and link), see the generated `docs/handover/database-dictionary.md` (run `npx tsx scripts/handover-docs.ts`).
The diagram of the core booking tables is in `docs/erd.md`.

## How to Read This

- There are **114 tables**, grouped below by area. Each table has one line on what it holds, its key columns, its
  links to other tables, and the main file that writes to it.
- Obvious columns (`id`, `created_at`, `updated_at`, simple `notes`) are left out.
- **Flag column:**
  - **money** = an amount in **cents** (an `integer`; 1250 means $12.50). Never a float.
  - **personal** = personal data about a customer, caller or staff member: a name, phone number, email, street
    address, IP address or a recording of their voice. Treat these with care in exports and logs.
- **Links (foreign keys)** come from the real database, built from the migrations. "No action" means the database
  refuses to delete the parent row while a child row points at it. "Cascade" means deleting the parent deletes the
  child rows too. Many tables keep an `order_id` or `customer_id` with **no** database link; these are marked
  "not linked" (the app keeps them in step, the database does not).
- Types: `int` integer, `text`, `bool` boolean, `date`, `timestamptz` (time with time zone), `jsonb` (structured
  data), `bytea` (file bytes), `real` and `numeric` (numbers with decimals).
- "Main writer" is the file that inserts or updates the rows. Where no file in `src/lib` writes the table, the Admin
  action file under `src/app` is named instead.

## Protected Tables (Database Rules)

Some tables have database triggers that refuse changes, whatever the app does:

| Table | Rule |
| --- | --- |
| `orders` | Delete and empty are refused, but only while the Owner's switch `ordersNoDeleteOn` is on (default off). A trigger also writes every status change to `order_status_history`. |
| `audit_log` | No delete; Books rows cannot be changed. |
| `messages` | The text of a message is locked; no early delete. |
| `sms_consents`, `terms_acceptances`, `terms_versions` | Append-only: no update, no delete. |
| `sms_reenroll_requests` | Guarded changes only. |
| `api_keys_log` | Append-only. |
| Books: `book_entries`, `book_mileage`, `journal_entries`, `journal_lines` | No delete; no edit (or frozen once posted / in a locked month). |
| Books: `book_bank_lines`, `book_bills`, `book_equipment`, `book_files`, `book_invoices`, `book_invoice_lines`, `book_locks`, `gl_accounts` | No delete. |

---

## 1. Orders and Booking

### orders

One row per booking (one rental day), from any channel: the phone line, Admin or the website.
Main writer: `src/lib/orders.ts` (the phone line also writes through `src/lib/ivr/flow.ts`; late payments in
`src/lib/late-payment.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| status | text | HOLD, PENDING_PAYMENT, CONFIRMED, DELIVERED, PICKED_UP, CANCELLED, NEEDS_ATTENTION, ON_HOLD, HOLD_EXPIRED | |
| channel | text | PHONE, POS (made in Admin) or WEB | |
| customer_id | int | The customer | |
| event_date / pickup_date | date | Delivery day and pickup day | |
| delivery_address | text | Where the items go | personal |
| text_phone | text | Number the order's texts go to (empty = the customer's phone) | personal |
| created_by_staff_id / created_by_role / created_by_name | int / text / text | "Placed By": the staff member who made it | personal |
| delivery_driver_id, pickup_driver_id, delivery_helper_id, pickup_helper_id | int | Staff for each stop | |
| delivery_vehicle_id, pickup_vehicle_id | int | Vehicle for each stop | |
| event_details | jsonb | Venue, on-site contact and phone, surface, power, guests | personal |
| subtotal_cents | int | Items total | money |
| delivery_zone / delivery_fee_cents | text / int | Delivery zone and fee | money |
| tax_percent / tax_cents | text / int | Sales tax rate and amount | money |
| tax_exempt, exempt_number, exempt_file_id | bool / text / int | Tax-exempt organization, its number, and the certificate file (`book_files`) | |
| services_cents / services_tax_cents | int | Custom services and their tax | money |
| offer_discount_cents / offer_note | int / text | Offer discount already taken off | money |
| hand_price_cents (+ reason, by, at) | int | A rentals price the Owner set by hand | money |
| total_cents | int | Items + delivery + tax: what the payment link charges | money |
| paid_cents | int | Amount paid so far | money |
| refunded_cents / refund_due_again_cents | int | Refunded, and refunds added back to the balance due | money |
| payment_group_id | int | Orders paid together with one charge share the first order's id | |
| payment_method | text | sola, cash, check or other | |
| sola_ref_num, stripe_payment_id | text | Card processor references | |
| payment_result / card_last4 | text | Last card answer, and the card's last 4 digits only | |
| hold_expires_at / link_opened_at / link_hold_kind | timestamptz / text | How long the items stay held for this order | |
| call_sid | text | The phone call that made it | |
| span_days | real | A closed day booked across: charged as this many days | |
| span_days_exact | numeric | The same span with two decimals, written and read only while `fractionalSpanOn` is on (CR-5, 0175) | |
| archived_at / archived_by | timestamptz / text | Archived by the Owner: hidden from All Orders, everything kept; only while `orderArchiveOn` is on (CR-4, 0174) | |

Links: `customer_id` → `customers` (no action); driver and helper ids → `admin_users` (no action); vehicle ids →
`vehicles` (no action). `exempt_file_id` and `payment_group_id` are not linked.

### order_items

The rental items on an order, with the price per item at the time.
Main writer: `src/lib/orders.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| product_id | int | The item | |
| qty | int | How many | |
| unit_price_cents | int | Price of one, copied when booked | money |

Links: `order_id` → `orders` (**cascade**); `product_id` → `products` (no action).

### order_services

Custom-amount services on an order (for example "Extra setup"), added by staff. Never touch stock.
Main writer: `src/lib/order-services.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| name | text | Service name, copied from the list | |
| amount_cents | int | Its price | money |
| taxable | bool | Sales tax applies | |
| locked_at | timestamptz | A payment was taken while it was on the order | |
| created_by | int | Staff member (not linked) | |

Links: `order_id` → `orders` (**cascade**).

### service_catalog

The Owner's list of services that can be added to any order (Delivery, Setup and so on).
Main writer: `src/lib/service-catalog.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name | text | Service name | |
| price_cents | int | Price for the first item | money |
| additional_price_cents | int | Price for each additional item | money |
| outside_kj_extra_cents | int | Extra charge outside Kiryas Joel | money |
| taxable, active | bool | Taxed; offered | |

Links: none.

### order_status_history

Every status change of an order (from, to, when), saved by a database trigger so none is missed.
Main writer: the database trigger `order_status_history_trg` on `orders`; `src/lib/status-history.ts` adds who and why.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| from_status / to_status | text | The change | |
| at | timestamptz | When | |
| user_id / reason | int / text | Who and why, when the app knows | |

Links: `order_id` → `orders` (**cascade**).

### delivery_events

Each step of a delivery or pickup stop with its time: out for delivery, delivered, picked up, problem, and extra
steps (accepted, loaded, arrived, returned, inspected).
Main writer: `src/lib/delivery-stages.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| stop | text | delivery or pickup | |
| stage | text | The step reached | |
| note / user_id / at | text / int / timestamptz | Note, who, when | |

Links: `order_id` is **not linked** to `orders`.

### delivery_photos

Photos taken at a delivery or pickup. The picture is in Cloudflare R2; only its key is here.
Main writer: `src/lib/delivery-photos.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| stop | text | delivery or pickup | |
| storage_key | text | Where the file is in R2 | personal (a photo of the customer's property) |
| taken_by / taken_by_name | int / text | Staff member | personal |

Links: `order_id` is **not linked**.

### address_checks

Orders whose house is not yet confirmed on the map, or whose re-check found a problem, with the alerts sent.
Main writer: `src/lib/address-checks.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order (also the key) | |
| address | text | The address checked | personal |
| status | text | unconfirmed, problem, confirmed or stopped | |
| paid_kind / paid_zone | text | The delivery zone the customer paid for | |
| tries / next_at / alerts | int / timestamptz / jsonb | Retry count, next try, alerts sent | |

Links: `order_id` → `orders` (no action).

### geocode_cache

Addresses already placed on the map, so each address is looked up only once (for delivery fees by area).
Main writer: `src/lib/delivery-areas.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| address | text | The address (key) | personal |
| lat / lng | double | Map position | personal |
| source | text | Which map service found it | |

Links: none.

### vehicles

The Owner's delivery vehicles. Turned off, never deleted.
Main writer: `src/lib/vehicles.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name | text | Vehicle name (unique, any case) | |
| capacity | int | Items it can carry in a day | |
| active | bool | In use | |

Links: none (orders point to it).

### terms_acceptances

Proof that a customer accepted the rental terms: the exact text and version, when, how and on which order.
Append-only. Main writer: `src/lib/rental-terms.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id / customer_id | int | The order and customer | |
| phone / caller_phone | text | The customer's number, and the caller ID | personal |
| terms_version / terms_hash / terms_text | text | Exactly what was accepted | |
| method / acceptance_statement | text | web_checkbox or staff_read, and the words acted on | |
| amount_cents | int | The amount shown when accepting | money |
| ip / user_agent / page_url | text | Browser details for web acceptances | personal |
| call_sid / accepted_at | text / timestamptz | Phone call and time | |

Links: `order_id` → `orders` (no action); `customer_id` → `customers` (no action).

### terms_versions

A stored copy of every version of the Terms and Conditions. Append-only.
Main writer: `src/lib/rental-terms.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| version | text | Version name (key) | |
| effective_date | text | Date shown, or "draft" | |
| text / text_hash | text | The full wording and its fingerprint | |

Links: none.

### pos_quote_versions

Each save of a quote made on Admin's New Booking screen, with the Books quote made from it.
Main writer: `src/lib/pos-quotes.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| quote_id / version | int | The quote and its version number (unique together) | |
| book_invoice_id | int | The Books quote | |
| event_date | date | The rental day | |
| customer_name / customer_phone | text | Who it is for | personal |
| form | jsonb | Everything typed on the form | personal |
| total_cents | int | Quote total | money |

Links: `book_invoice_id` → `book_invoices` (no action).

---

## 2. Stock (Products, Units, Stock Blocks)

### categories

Groups of items in the catalog (for example "Bounce Houses"), with their phone menu key.
Main writer: `src/app/admin/(app)/catalog/actions.ts` (no `src/lib` writer).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / description / spoken_name | text | Shown and spoken names | |
| ivr_digit | int | Phone menu key (unique; empty = not on the phone menu) | |
| sort_order / active | int / bool | Order and on/off | |

Links: none (products point to it).

### products

Each rental item in the catalog, with its price and how many units are owned.
Main writer: `src/app/admin/(app)/catalog/actions.ts`; prices also by `src/lib/product-prices.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| category_id | int | Its category | |
| name / description / spoken_description / dimensions | text | Shown and spoken details | |
| price_cents | int | Price per rental day | money |
| quantity | int | Units owned (the stock count) | |
| stock_group | text | Items that share one physical unit | |
| size_order | int | Size within its category (for "next size up or down") | |
| active / trashed_at | bool / timestamptz | On the catalog; in Garbage | |
| details | jsonb | Equipment details by the Owner's field names (staff only) | |
| details_public | jsonb | The detail names ticked Show on Website; empty = all internal; read only while `equipmentDetailsPublicOn` is on (WF-26, 0176) | |

Links: `category_id` → `categories` (no action).

### product_prices

Every catalog price change, and prices scheduled for a later day (applied by the daily job). Never deleted.
Main writer: `src/lib/product-prices.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| product_id | int | The item | |
| price_cents | int | The new price | money |
| effective_from | date | From which day | |
| applied_at / cancelled_at | timestamptz | Put into effect; cancelled | |

Links: `product_id` → `products` (no action).

### catalog_drafts

A draft of changes to a live catalog item, waiting to be published or discarded.
Main writer: `src/lib/catalog-drafts.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| product_id | int | The item (one open draft each) | |
| fields | jsonb | The changed fields | |
| published_at / discarded_at | timestamptz | How the draft ended | |

Links: `product_id` → `products` (no action).

### equipment_units

Each physical unit of an item (for example CASTLE-01), with its condition and status.
Main writer: `src/lib/units.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| product_id | int | Which item it is | |
| code | text | Unit code (unique) | |
| serial / model / location | text | Details | |
| purchase_price_cents / replacement_value_cents | int | Cost and replacement value | money |
| condition | text | good, fair or poor | |
| status | text | available, maintenance, damaged, missing or unavailable | |

Links: `product_id` → `products` (no action).

### unit_status_history

Every change of a unit's status.
Main writer: `src/lib/units.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| unit_id | int | The unit | |
| from_status / to_status / reason | text | The change and why | |
| user_id / at | int / timestamptz | Who and when | |

Links: `unit_id` → `equipment_units` (no action).

### unit_bookings

One row per unit per rental day. A unique index means the database itself refuses the same unit twice on one day.
Main writer: `src/lib/units.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| unit_id / day | int / date | The unit and day (unique together) | |
| order_id | int | The order using it | |

Links: `unit_id` → `equipment_units` (no action); `order_id` → `orders` (no action).

### stock_blocks

Units of an item taken out of stock for a range of days (repair, maintenance, private use). Counted only while the
setting `stockBlocksOn` is on. Ended, never deleted.
Main writer: `src/lib/stock-blocks.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| product_id | int | The item | |
| qty | int | How many units | |
| from_date / to_date | date | The days blocked | |
| reason | text | Why | |
| ended_at / ended_by | timestamptz / int | Ended early | |

Links: `product_id` → `products` (no action).

### catalog_files

The catalog PDF files the Owner uploads (one is current; old files are kept).
Main writer: `src/lib/catalog-pdf.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| file_name / size_bytes | text / int | The file | |
| complete / current | bool | Fully uploaded; the one sent now | |

Links: none.

### catalog_file_chunks

The bytes of each catalog PDF, in pieces.
Main writer: `src/lib/catalog-pdf.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| file_id / idx | int | The file and piece number (key) | |
| data | bytea | The bytes | |

Links: `file_id` → `catalog_files` (no action).

---

## 3. Customers and Contacts

### customers

One row per customer, often made automatically from caller ID.
Main writer: `src/lib/orders.ts` (also `src/lib/sms-inbound.ts` and `src/lib/sms-consent.ts` for texters).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name | text | Name (empty until given) | personal |
| phone | text | Phone number | personal |
| email | text | Email | personal |
| address | text | Address | personal |
| customer_type | text | Type from the Owner's list | |
| sms_opt_out | bool | Replied STOP | |
| marketing_opt_in / marketing_opt_in_at | bool / timestamptz | Promotional texts allowed | |
| is_test | bool | A test entry, left out of campaigns | |
| time_zone (+ source, set_at) | text | The customer's own time zone, for quiet hours | |

Links: none (many tables point to it).

### customer_contacts

A customer's other phones, emails, addresses and people who may act for them. Removed, never deleted.
Main writer: `src/lib/customer-contacts.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| customer_id | int | The customer | |
| kind | text | phone, email, address or person | |
| value / label | text | The contact detail and its label | personal |
| removed_at / removed_by | timestamptz / int | Taken off | |

Links: `customer_id` → `customers` (no action).

### customer_discounts

A discount for one customer by phone number (dollars or percent off rentals, before tax).
Main writer: `src/app/admin/(app)/discounts/actions.ts` and `src/app/admin/(app)/customers/give-discount/actions.ts`
(no `src/lib` writer).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| phone | text | The customer's number | personal |
| kind | text | amount or percent | |
| amount_cents / percent | int / numeric | The discount | money (amount_cents) |
| ends_on / active | date / bool | End date; on or off | |

Links: none (matched by phone, not by customer id).

### directory_entries

The community directory used by the phone line's address lookup. Owner only; these are not customers.
Main writer: `src/lib/directory.ts` and `src/lib/directory-sheet.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| last_name / first_name (and Yiddish names) | text | Household name | personal |
| house / street / unit / town / state / zip | text | Address | personal |
| phone | text | Household phone | personal |
| area_printed / sort_order | text / double | As printed; row order | |

Links: none.

### website_inquiries

Leads from the website's contact and organization forms. A lead only, never an order or a hold.
Main writer: `src/lib/inquiries.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| kind / status | text | contact or organization; lead status | |
| name / phone / email / address / town | text | Who and where | personal |
| event_date / interest / message | date / text | What they asked for | |
| org_name / attendance / po_required | text / int / bool | Organization details | |
| order_texts_asked / promo_texts_asked / consent_words | bool / text | The text boxes they ticked and the exact words shown | |
| ip / user_agent / source_page | text | Browser details | personal |
| duplicate_of / customer_id / assigned_to | int | Links kept by the app (not linked) | |
| history | jsonb | Every change | |

Links: none in the database.

---

## 4. Payments

There is **no single payments table**. A payment is recorded on the order itself (`orders.paid_cents`,
`payment_method`, `sola_ref_num`, `stripe_payment_id`, `card_last4`) and as an income row in Books
(`book_entries`, with `order_id` and `ref`). The tables below hold refunds, disputes, processor records and phone
payment tries.

### refund_requests

A refund prepared by someone other than the Owner. Nothing is refunded until the Owner approves that exact refund.
Main writer: `src/lib/refund-requests.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| payment_key | text | Which payment to refund | |
| amount_cents | int | Amount asked | money |
| reason / balance_mode | text | Why; final or added back to the balance | |
| status | text | pending, approving, done, failed or declined | |
| requested_by / decided_by / refund_id | int | Who asked, who decided, the refund made | |

Links: `order_id` → `orders` (no action).

### order_refunds

Each refund made (from Admin, or found in Stripe's dashboard).
Main writer: `src/lib/refunds.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order | |
| amount_cents | int | Amount refunded | money |
| stripe_refund_id | text | Stripe's id (unique) | |
| status | text | succeeded, pending or failed | |
| source / provider | text | admin or stripe_dashboard; stripe or sola | |
| balance_mode | text | final, or added back to the balance due | |

Links: `order_id` → `orders` (no action).

### order_disputes

Card disputes (chargebacks) reported by Stripe.
Main writer: `src/lib/stripe-ops.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| stripe_dispute_id | text | Stripe's id (unique) | |
| order_id | int | The order | |
| amount_cents | int | Amount disputed | money |
| reason / status | text | Stripe's reason and status | |
| evidence_due_by / evidence_sent_at | timestamptz | Evidence dates | |

Links: `order_id` → `orders` (no action).

### stripe_balance_lines

A copy of Stripe's balance lines (charges, refunds, fees), synced from Stripe.
Main writer: `src/lib/stripe-ops.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| id | text | Stripe's id (key) | |
| type / description | text | Kind of line | |
| amount_cents / fee_cents / net_cents | int | Gross, fee and net | money |
| order_id / payout_id | int / text | Matched order and payout (not linked) | |

Links: none.

### stripe_payouts

A copy of Stripe's payouts to the bank.
Main writer: `src/lib/stripe-ops.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| id | text | Stripe's id (key) | |
| amount_cents | int | Payout amount | money |
| status / arrival_date | text / timestamptz | Payout status and date | |

Links: none.

### phonepay_attempts

Each try to pay by card on the phone (Sola PhonePay, or the Stripe keypad). Never any card data.
Main writer: `src/lib/sola-phonepay.ts` (also `src/lib/ivr/flow.ts` and `src/lib/phonepay-watch.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| order_id | int | The order (empty for an Owner custom charge) | |
| kind | text | order or custom | |
| call_sid / pay_leg_sid | text | The calls involved | |
| amount_cents | int | Amount asked | money |
| result / matched / sola_ref | text / bool / text | Outcome and Sola's reference | |
| last4 / card_type | text | Last 4 digits and card brand only | |
| caller_phone | text | The caller's number (declines are counted per phone) | personal |
| try_number | int | Which try on the call (1 to 6) | |

Links: `order_id` → `orders` (no action).

### phonepay_blocks

Phone numbers blocked from paying by phone after too many declines in 24 hours; staff unlock them.
Main writer: `src/lib/phonepay-watch.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| phone | text | The blocked number | personal |
| declines | int | Declines counted | |
| unlocked_at / unlocked_by | timestamptz / int | Unlocked by staff | |

Links: none.

---

## 5. Books

The Owner's bookkeeping. Nothing is deleted; a correction is a new row. Most of these tables are protected by
database triggers (see "Protected Tables"). Money in Books is always in cents.

### book_entries

The money ledger: income, deposits, cancellation fees, expenses, refunds, processor fees and contractor payments.
Paid bookings are written automatically (source "auto"), split into rental, delivery, services, tax and tip.
Main writer: `src/lib/books.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| entry_date / kind / category | date / text / text | When and what kind | |
| amount_cents | int | Total amount | money |
| rental_cents / delivery_cents / services_cents / tax_cents / tip_cents | int | The split of a booking payment | money |
| method / check_no / ref | text | How paid; check number; processor reference | |
| party / person_name | text | Vendor, customer or person paid (1099 totals) | personal |
| order_id / invoice_id / bill_id / product_id / project_id / file_id | int | Related records (not linked) | |
| tax_period / county / tax_exempt | text / text / bool | Sales tax details | |
| source / corrects_id | text / int | auto or manual; the row this corrects | |

Links: none in the database. One auto income row per order and reference (unique index).

### book_categories

Expense and income categories for the ledger.
Main writer: `src/lib/books-doc-categories.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| kind / name | text | expense or income; name (unique) | |
| active / sort_order | bool / int | On or off; order | |

Links: none.

### book_invoices

Invoices, quotes and credit notes (often for schools and institutions paying by check).
Main writer: `src/lib/invoices.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| number / kind / status | text | INV-1001, Q-1001 or CN-1001; invoice, quote or credit note; draft, open or void | |
| customer_name / customer_email / customer_phone / billing_address | text | Who it is for | personal |
| customer_id / order_id | int | Related customer and order (not linked) | |
| issue_date / due_date / terms_days | date / int | Dates and terms | |
| amount_cents / subtotal_cents / discount_cents / tax_cents / deposit_required_cents | int | Amounts | money |
| tax_exempt / exempt_cert_no / exempt_file_id | bool / text / int | Tax exemption | |
| link_version | int | Raised to cancel old customer links | |

Links: none in the database.

### book_invoice_lines

The lines of an invoice.
Main writer: `src/lib/invoices.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| invoice_id | int | The invoice (not linked) | |
| description / detail / line_kind | text | What the line is | |
| qty | int | Quantity | |
| unit_cents / line_cents | int | Price each and line total | money |

Links: none in the database.

### book_bills

Bills the business owes. Payments are expense rows in `book_entries`.
Main writer: `src/app/admin/(app)/bookkeeping/actions.ts` (no `src/lib` writer).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| vendor / category | text | Who and what | |
| bill_date / due_date | date | Dates | |
| amount_cents | int | Amount owed | money |
| status / recurring_id / file_id | text / int / int | open or void; from a recurring bill; receipt | |

Links: none.

### book_recurring

Recurring expenses and subscriptions; each due date makes a bill.
Main writer: `src/app/admin/(app)/bookkeeping/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| vendor / category / method | text | Who, what, how paid | |
| amount_cents | int | Amount each time | money |
| frequency / next_date / active | text / date / bool | How often; next due; on or off | |

Links: none.

### book_bank_lines

Bank or card statement lines (CSV upload), matched to ledger entries.
Main writer: `src/lib/bank-line-tools.ts` (also `src/lib/books.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| account / import_name | text | bank or card; the upload | |
| line_date / description | date / text | The statement line | |
| amount_cents | int | + money in, - money out | money |
| status / matched_entry_ids | text / jsonb | unmatched, matched or ignored; matched entries | |

Links: none.

### book_reconciliations

A finished bank or card reconciliation, kept as a snapshot. Reopening needs the Owner and a reason.
Main writer: `src/lib/books-reconcile.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| account / period_from / statement_date | text / date / date | Which statement | |
| beginning_cents / ending_cents / lines_cents / difference_cents / adjustment_cents | int | Balances | money |
| snapshot | jsonb | The lines as they were | |
| status (+ reopened by, at, reason) | text | completed or reopened | |

Links: none.

### book_equipment

Equipment purchases (rental items), for profit per item and the depreciation list.
Main writer: `src/lib/books-equipment.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| product_id / name | int / text | The item | |
| purchase_date / in_service_date / life_years | date / date / int | Depreciation dates and years | |
| cost_cents / salvage_cents / disposed_cents | int | Cost, salvage value, amount received when sold | money |
| asset_tag / serial / condition / location | text | Details | |

Links: none.

### book_mileage

Business trips by vehicle, in tenths of a mile.
Main writer: `src/app/admin/(app)/bookkeeping/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| trip_date / vehicle / purpose | date / text / text | The trip | |
| driver | text | Who drove | personal |
| miles_tenths | int | Miles x 10 | |
| order_id / corrects_id | int | Related order; corrected row | |

Links: none.

### book_locks

Locked months (YYYY-MM): no entries dated in them can be added. Only the Owner reopens, with a reason.
Main writer: `src/lib/books-year-close.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| month | text | The month (key) | |
| status / reopen_reason | text | locked or reopened; why | |

Links: none.

### book_files

Receipts and tax-exempt certificates, stored privately in the database (Owner-only download).
Main writer: `src/lib/tax-exempt.ts` and `src/app/admin/(app)/bookkeeping/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / content_type / size_bytes | text / text / int | The file | |
| data | bytea | The bytes (may hold names and addresses) | personal |

Links: none.

### gl_accounts

The chart of accounts for the general ledger, entered or approved by the accountant.
Main writer: `src/app/admin/(app)/bookkeeping/gl-actions.ts` (no `src/lib` writer).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| code / name | text | Account code (unique) and name | |
| type | text | asset, liability, equity, income, cogs, expense, other_income or other_expense | |
| parent_id / active | int / bool | Parent account; on or off | |

Links: none.

### journal_entries

Double-entry journal entries: draft, pending, posted, reversed. Never deleted.
Main writer: `src/lib/gl.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| entry_date / memo | date / text | When and what | |
| source / source_ref | text | manual, books or reversal; e.g. "book_entry:123" (unique) | |
| status | text | draft, pending, posted or reversed | |
| total_cents | int | Entry total | money |
| prepared_by / approved_by / reverses_id | int | People and the entry it reverses | |

Links: none.

### journal_lines

The debit and credit lines of a journal entry.
Main writer: `src/lib/gl.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| entry_id / account_id / project_id | int | Entry, account, project (not linked) | |
| debit_cents / credit_cents | int | Amounts | money |

Links: none.

### book_tax_filings

A sales tax return marked filed and paid, one per period.
Main writer: `src/lib/books-tax-filings.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| period_label / period_from / period_to | text / date / date | The period (label unique) | |
| filed_on / confirmation | date / text | Filing date and confirmation | |
| amount_cents | int | Amount paid | money |

Links: none.

### book_deposits

Cash and checks taken to the bank together.
Main writer: `src/lib/books-deposits.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| deposit_date | date | Deposit day | |
| total_cents | int | Deposit total | money |

Links: none.

### book_deposit_items

Which ledger entries went into each bank deposit.
Main writer: `src/lib/books-deposits.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| deposit_id | int | The deposit | |
| entry_id | int | The ledger entry (unique: deposited once) | |

Links: `deposit_id` → `book_deposits` (no action).

### book_chargebacks

Card chargebacks in Books; a lost one is booked once as money out.
Main writer: `src/lib/books-chargebacks.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| provider / status / reason | text | sola, stripe or other; open, won or lost | |
| order_id / stripe_dispute_id | int / text | Related order and Stripe dispute | |
| amount_cents / fee_cents | int | Amount and fee | money |
| dispute_date / booked_at | date / timestamptz | Dates | |

Links: none.

### book_records

Collection notes, staff reimbursement requests, insurance policies and claims, permits and certificates.
Main writer: `src/lib/books-records.ts` (also `books-milestones.ts`, `books-tax-amend.ts`, `books-chargeback-cases.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| kind / title / status | text | Which kind; title; open, approved, declined or closed | |
| details | jsonb | The fields for that kind | personal (may hold names) |
| order_id / customer_id / file_id | int | Related records (not linked) | |
| amount_cents | int | Amount | money |
| starts_on / ends_on / follow_up_on | date | Dates | |

Links: none.

### book_supplies

Consumable supplies, apart from rental equipment.
Main writer: `src/lib/books-supplies.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / unit | text | Supply name (unique) and unit | |
| reorder_at / active | int / bool | Reorder level; on or off | |

Links: none.

### book_supply_moves

Every supply stock movement (received, used, reserved, released, damaged, counted). Never changed or deleted.
Main writer: `src/lib/books-supplies.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| supply_id / order_id | int | The supply and related order | |
| kind / qty / reason | text / int / text | The movement | |
| override | bool | Allowed below zero by staff | |

Links: none.

### paid_services

The register of paid services the business uses or might use, with price and terms. "Approve" only records the
Owner's yes; nothing here signs up or buys anything.
Main writer: `src/lib/paid-services.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / purpose / plan / billing / price | text | The service and its terms | |
| monthly_cents / annual_cents | int | Cost | money |
| trial_ends / renews_on | date | Dates | |
| status / price_seen | text | listed, approved, declined or cancelled; the price the Owner saw | |

Links: none.

---

## 6. Phone

### call_sessions

One row per phone call on the hotline, with everything the call has collected so far (in `data`).
Main writer: `src/lib/ivr/flow.ts` and `src/lib/ivr/session.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| call_sid | text | Twilio's call id (key) | |
| from_number | text | Caller ID | personal |
| order_id | int | The order made on the call | |
| data | jsonb | The call's state: cart, name, address, email, keys pressed | personal |
| status / outcome | text | in_progress or completed; browsing, carted, checked_out, dropped or forwarded | |

Links: `order_id` → `orders` (no action).

### call_events

The caller's journey: one row per thing that happened on a call, in order. Long digit runs are removed.
Main writer: `src/lib/call-journey.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| call_sid | text | The call (not linked) | |
| step / kind / label | text | What happened | |
| detail | jsonb | Keys pressed or words said | personal |

Links: none.

### spoken_answers

Answers a caller said out loud (name, address, email), recorded and typed up by speech to text.
Main writer: `src/lib/speech-to-text.ts` (also `src/lib/ivr/flow.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| call_sid / field | text | The call and which answer | |
| recording_sid / recording_url | text | The recording at Twilio | personal (voice) |
| text | text | What was heard | personal |
| order_id / customer_id | int | Related records (not linked) | |

Links: none.

### voicemail_boxes

Voicemail boxes: the Main box, one per menu key, and personal boxes for staff.
Main writer: `src/lib/voicemail.ts` and `src/lib/vm-boxes.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / is_main / extension_key / box_number | text / bool / text / text | Which box | |
| greeting_text / greeting_key / name_key | text | Greeting words and recordings | |
| notify_sms / notify_email | text[] | Who is alerted for new messages | personal |
| owner_user_id | int | Staff member who owns a personal box | |
| pin_hash / wrong_tries / locked_until | text / int / timestamptz | Box password (hashed) and lockout | |

Links: none.

### voicemails

One caller message. Audio stays at Twilio or in R2 and is played through signed or signed-in routes.
Main writer: `src/lib/voicemail.ts` (also `vm-boxes.ts`, `ivr/vmail.ts`, `speech-to-text.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| box_id | int | The box | |
| from_number | text | Caller ID | personal |
| recording_sid / recording_url / pieces | text / text / int | The recording | personal (voice) |
| transcription | text | Typed-up message (off by default) | personal |
| state / urgent / ready | text / bool / bool | recording, reviewing, submitted or replaced | |
| heard_at / heard_by | timestamptz / int | Heard by staff | |
| deleted_at / purged_at | timestamptz | Hidden; removed for good | |
| order_id / audio_of / from_box_id | int | Related order; forwarded copies (not linked) | |

Links: `box_id` → `voicemail_boxes` (no action); `heard_by` → `admin_users` (no action).

### voicemail_actions

Every voicemail action taken by phone, with who and when.
Main writer: `src/lib/vm-boxes.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| box_id / voicemail_id / user_id | int | Which box, message and person | |
| action / detail / call_sid | text | What was done | |

Links: none.

### vm_access_log

Every staff voicemail sign-in by phone, and lockouts.
Main writer: `src/lib/vm-access.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| call_sid / from_number | text | The call and caller ID | personal |
| result | text | ok, wrong_pin, locked, refused_locked or no_pin | |

Links: none.

### voice_prompts

The current words (or recording) for each phone line, and the Owner's approval.
Main writer: `src/lib/prompt-recordings.ts` and `src/lib/prompt-versions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| key | text | The line (key) | |
| text / audio_url / recording_id | text / text / int | What plays | |
| line_set | text | Fingerprint for a combined recording | |
| approved_at / approved_by | timestamptz / int | Owner's OK (unapproved lines never play) | |

Links: none.

### prompt_versions

Every version of a phone line or message: draft, live, replaced, discarded. Never deleted.
Main writer: `src/lib/prompt-versions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| prompt_key / text / status / note | text | The line, its words and state | |
| approved_by / approved_at | int / timestamptz | Approval | |

Links: none.

### prompt_recordings

Phone line recordings: uploads (MP3 or WAV) and Google voice recordings. Never deleted.
Main writer: `src/lib/prompt-recordings.ts` (also `src/lib/make-recording.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| prompt_key / source | text | The line; upload or google | |
| file_name / content_type / size_bytes | text / text / int | The file | |
| wording / complete | text / bool | Words at the time; fully uploaded | |

Links: none.

### prompt_recording_chunks

The bytes of each recording, in pieces.
Main writer: `src/lib/prompt-recordings.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| recording_id / idx | int | Recording and piece (key) | |
| data | bytea | The bytes | |

Links: `recording_id` → `prompt_recordings` (no action).

### recording_slots

The exact text the Owner confirmed for each recording slot, and the voice artist's progress.
Main writer: `src/lib/slot-status.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| key | text | The slot (key) | |
| confirmed_text (+ at, by) | text | The confirmed words | |
| recorded_at / recorded_by | timestamptz / int | Recorded | |

Links: none.

### music_tracks

Hold music the Owner uploads, kept as short phone-quality pieces in R2.
Main writer: `src/app/admin/(app)/phone/music/actions.ts` (no `src/lib` writer).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / original_name / original_type | text | The song | |
| pieces / piece_seconds / duration_sec | int | How it is cut up | |
| complete / trashed_at | bool / timestamptz | Ready; in Garbage | |

Links: none.

### music_radio

Where each place's hold music is now (song, piece, start time), so it plays like a radio.
Main writer: `src/lib/music.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| place | text | Which hold place (key) | |
| track_pos / piece / started_at | int / int / timestamptz | Position now | |

Links: none.

---

## 7. Texts and Emails

### messages

Every text message in and out of the hotline number.
Main writer: `src/lib/sms.ts` (incoming: `src/lib/sms-inbound.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| direction | text | in or out | |
| from_number / to_number / contact_phone | text | Numbers (contact_phone = the customer) | personal |
| body / media_urls | text / jsonb | The message and its files | personal |
| kind / event | text | transactional, marketing, system or inbound; what triggered it | |
| twilio_sid / status / error_code | text | Twilio's id and delivery status | |
| customer_id / order_id | int | Related customer and order | |
| send_after | timestamptz | A promotional text held for quiet hours | |

Links: `customer_id` → `customers` (no action); `order_id` → `orders` (no action).

### message_files

Files sent and received with texts. The file is in R2; only its key is here.
Main writer: `src/lib/message-files.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| message_id / customer_id / order_id | int | Related records (not linked) | |
| direction / contact_phone | text | in or out; the customer's number | personal |
| storage_key / file_name / source_url | text | Where the file is | personal (customer's file) |

Links: none.

### sms_auto_replies

The Owner's keyword auto-replies for texts and emails. New or changed words wait until the Owner switches them on.
Main writer: `src/lib/sms-auto-replies.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| keywords / reply / channel | text | Trigger words, reply, sms or email | |
| file_id / is_catalog | int / bool | Attached file; sends the catalog | |
| repeat_amount / repeat_unit / after_reply_id | int / text / int | Repeat limits and conditions | |
| active_hours | text | always, closed or shabbos | |
| approved_text / approved_at / approved_by | text / timestamptz / int | The exact words the Owner approved | |

Links: none.

### sms_consents

The permanent record of every text-message consent: opt in, opt out, declined, with the exact words shown.
Append-only. Main writer: `src/lib/sms-consent.ts` (also `src/lib/sms-inbound.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| customer_id | int | The customer | |
| phone / caller_phone | text | The number and the caller ID | personal |
| scope / action / source / method | text | transactional or marketing; opt_in, opt_out or declined; where and how | |
| wording / wording_version / response | text | Exact words shown, and what the person did | personal (response may be a voice transcript) |
| speech_confidence | real | Speech recognition confidence | |
| ip / user_agent / page_url | text | Website sign-up details | personal |
| corrects_consent_id / reenrolls_after_id | int | The row this corrects or follows | |

Links: `customer_id` → `customers` (no action); `corrects_consent_id` and `reenrolls_after_id` → `sms_consents`
(no action).

### sms_reenroll_requests

A customer who texted STOP and then START: one pending confirmation for 24 hours, waiting for YES. Never deleted.
Main writer: `src/lib/sms-reenroll.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| phone | text | The number (one pending each) | personal |
| customer_id | int | The customer | |
| scope / status / resolution | text | transactional or marketing; pending, confirmed, expired or canceled | |
| prompt_text / start_message | text | What was sent and received | personal |
| confirm_consent_id | int | The consent row that confirmed it | |

Links: `customer_id` → `customers` (no action); `confirm_consent_id` → `sms_consents` (no action).

### sms_campaigns

Seasonal promotional text campaigns. The Owner approves the words.
Main writer: `src/lib/campaigns.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / body / status | text | The campaign; draft, approved, sent or canceled | |
| approved_by / sent_by | int | Who approved and sent | |
| eligible_count / sent_count / held_count / skipped_count | int | Results | |
| picture_ids / rentals_link | jsonb / bool | Pictures; add the Rentals link | |

Links: none.

### sms_campaign_sends

One row per customer per campaign (never twice).
Main writer: `src/lib/campaigns.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| campaign_id / customer_id | int | Campaign and customer (unique together) | |
| phone | text | Number sent to | personal |
| status / reason / message_id | text / text / int | sent, held or skipped | |

Links: `campaign_id` → `sms_campaigns` (no action). `customer_id` is not linked.

### promo_pictures

Pictures for promotional picture texts: a phone-ready JPG and the full-size original.
Main writer: `src/lib/promo-pictures.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| token | text | Unguessable id in the public picture link (unique) | |
| source / product_id / file_name | text / int / text | Where it came from | |
| jpg / jpg_bytes / width / height | bytea / int | The phone-ready picture | |
| original_complete | bool | Full-size original uploaded | |

Links: none.

### promo_picture_chunks

The full-size original pictures, in pieces.
Main writer: `src/lib/promo-pictures.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| picture_id / idx | int | Picture and piece (key) | |
| data | bytea | The bytes | |

Links: `picture_id` → `promo_pictures` (no action).

### email_unsubscribes

Email addresses that unsubscribed from promotional emails (booking and payment emails still go out).
Main writer: `src/lib/unsubscribe.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| email | text | The address (key) | personal |

Links: none.

### email_events

Resend's delivery notices for each email (delivered, bounced, complained).
Main writer: `src/lib/email-events.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| notice_id | text | Resend's notice id (unique) | |
| type / subject / detail | text | What happened | |
| email | text | The address | personal |

Links: none.

### held_emails

Order emails kept over Shabbos and Yom Tov and sent right after.
Main writer: `src/lib/held-emails.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| to_address | text | Recipient | personal |
| subject / body / attachments / opts | text / text / jsonb / jsonb | The email | personal |
| hold_kind / send_at / sent_at / tries / error | text / timestamptz / timestamptz / int / text | Sending state | |

Links: none.

### inbox_raw

Each raw email received at info@ (the Cloudflare worker sends it in pieces).
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| upload_id | text | The upload (key) | |
| parts / email_id | int | Pieces expected; the email made from it | |

Links: none.

### inbox_raw_chunks

The bytes of each raw email, in pieces.
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| upload_id / idx | text / int | Upload and piece (key) | |
| data | bytea | The bytes | personal |

Links: `upload_id` → `inbox_raw` (no action).

### inbox_emails

Emails received at info@, shown in Admin's Inbox. Nothing is deleted (trash and spam only hide).
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| message_id / upload_id | text | Email ids | |
| from_address / from_name / to_address | text | Sender and recipient | personal |
| subject / text_body / html_body | text | The email | personal |
| customer_id | int | Matched customer | |
| starred / important / labels / archived_at / trashed_at / snoozed_until / spam_at | various | Inbox state | |

Links: `customer_id` → `customers` (no action).

### inbox_labels

The Inbox's labels.
Main writer: `src/lib/inbox-folders.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / color | text | Label name (unique) and color | |

Links: none.

### inbox_drafts

Email drafts, saved while writing; sending or discarding keeps the row.
Main writer: `src/lib/inbox-folders.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| reply_to_email_id / forward_of_email_id | int | The email answered or forwarded | |
| to_address / subject / body / body_html | text | The draft | personal |
| send_at / send_error / sent_reply_id | timestamptz / text / int | Scheduled send | |
| file_ids / attach_catalog | int[] / bool | Attachments | |

Links: `reply_to_email_id` and `forward_of_email_id` → `inbox_emails` (no action).

### inbox_files

Email attachments, received or sent. Big files are kept in R2.
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| email_id / reply_id | int | The email | |
| file_name / content_type / size_bytes | text / text / int | The file | personal |
| complete / too_big / in_r2 | bool | Upload state | |

Links: `email_id` → `inbox_emails` (no action).

### inbox_file_chunks

The bytes of each attachment, in pieces.
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| file_id / idx | int | File and piece (key) | |
| data | bytea | The bytes | personal |

Links: `file_id` → `inbox_files` (no action).

### inbox_replies

Emails sent from Admin: replies, new emails, sign-in codes, catalogs and automatic emails.
Main writer: `src/lib/inbox.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| email_id | int | The email answered (empty for a new email) | |
| to_address / subject / body | text | The email | personal |
| sent / error / kind | bool / text / text | Result; sent, code, catalog or auto | |

Links: `email_id` → `inbox_emails` (no action).

### catalog_email_requests

Emails to info@ asking for the catalog, and whether a reply went out.
Main writer: `src/lib/catalog-send.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| sender | text | Who asked | personal |
| subject / replied / reason | text / bool / text | The request and result | |

Links: none.

---

## 8. Staff and Audit

### admin_users

Staff accounts: name, role, sign-in details.
Main writer: `src/lib/auth.ts` (sign-in fields); staff are added in `src/app/admin/(app)/staff/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / phone / email / username / google_email | text | Who, and how they sign in (phone unique) | personal |
| role / role_id | text / int | owner, secretary or delivery; the custom role | |
| active / access_expires_at | bool / timestamptz | Allowed to sign in | |
| password_hash / pin_hash / totp_secret / totp_recovery_hashes | text / jsonb | Hashed or sealed secrets (never plain) | |
| failed_logins / locked_until / last_login_at / last_active_at | int / timestamptz | Sign-in history | |

Links: none (orders, voicemails and overrides point to it).

### staff_roles

Staff roles with the screens and actions ticked for each.
Main writer: `src/app/admin/(app)/staff/roles-actions.ts` (also `src/lib/books-roles.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / preset | text | Role name (unique); secretary or delivery preset | |
| perms | text[] | The ticks | |

Links: none.

### user_permission_overrides

One person's own changes to their role's ticks.
Main writer: `src/app/admin/(app)/staff/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / permission | int / text | Person and permission (key) | |
| allowed | bool | Allowed or not | |

Links: `user_id` → `admin_users` (no action).

### admin_sessions

Signed-in Admin sessions (only a hash of the cookie is kept).
Main writer: `src/lib/auth.ts` (also `two-step.ts`, `kept-idle.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / method | int / text | Who and how | |
| token_hash | text | Hash of the session cookie (unique) | |
| user_agent / expires_at / two_step_state | text / timestamptz / text | Session details | |

Links: none.

### login_codes

Sign-in codes sent by text or email (only a hash is kept).
Main writer: `src/lib/auth.ts` (also `src/lib/api-keys.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / channel | int / text | Who and where it was sent | |
| code_hash / attempts / expires_at / used_at | text / int / timestamptz | The code and its use | |

Links: none.

### sign_ins

Every staff sign-in, kept with its sign-out time. No codes or passwords.
Main writer: `src/lib/known-devices.ts` and `src/lib/auth.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / method | int / text | Who and how | |
| token_hash / user_agent / location | text | Device and rough place | personal (location) |
| signed_in_at / expires_at / signed_out_at / end_reason | timestamptz / text | Times | |
| device_id / new_device / kept_signed_in | int / bool | Remembered device | |

Links: none.

### known_devices

Computers and phones where someone signed in, known by a lasting cookie (only its hash is kept).
Main writer: `src/lib/known-devices.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / token_hash | int / text | Who and the device cookie hash | |
| device / location | text | Device name and rough place | personal (location) |
| last_seen_at / removed_at / failed_logins / locked_until | timestamptz / int | Device state | |

Links: none.

### audit_log

The activity log: who did what, with before and after values. No deletes; Books rows cannot be changed.
Main writer: many files (about 120 in `src/lib` and 70 Admin action files each add their own rows); Books rows by
`bookAudit` in `src/lib/books.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / action | int / text | Who and what | |
| entity_type / entity_id | text | The record changed | |
| before / after | jsonb | The values | personal (may hold customer details) |
| ip / user_agent | text | Browser details | personal |

Links: none.

### api_keys

The Owner-only API Keys page: service keys, stored encrypted and shown as the last 4 only.
Main writer: `src/lib/api-keys.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / service / purpose / mode | text | Which key (name unique); test or live | |
| value_enc / last4 | text | Encrypted value and last 4 | |
| vercel_synced_at / vercel_error | timestamptz / text | Copied to Vercel | |

Links: none.

### api_keys_log

Every action on the API Keys page. Append-only.
Main writer: `src/lib/api-keys.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / action / key_name / ok | int / text / text / bool | What happened | |
| ip / user_agent | text | Browser details | personal |

Links: none.

### api_keys_unlocks

Short unlocks of the API Keys page (only a hash is kept).
Main writer: `src/lib/api-keys.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id / token_hash / expires_at | int / text / timestamptz | Who and until when | |

Links: none.

### tasks

Jobs for staff in the Task Manager; a subtask has a parent.
Main writer: `src/app/admin/tasks/actions.ts` (also `src/lib/changed-time-notice.ts`).

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| title / notes | text | The job | |
| due_date / due_time / priority / status | date / text / text / text | Deadline and state | |
| assigned_to / order_id / project_id / parent_id | int | Related records (not linked) | |

Links: none.

### task_projects

A group of tasks (an event or a booking), with its own profit.
Main writer: `src/app/admin/tasks/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / notes / status | text | The project; open or closed | |
| order_ids | jsonb | Bookings whose income counts | |

Links: none.

### staff_rates

Hourly rate per staff member (Owner only).
Main writer: `src/app/admin/tasks/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| user_id | int | The person (key) | |
| hourly_cents | int | Hourly rate | money, personal (pay) |

Links: none.

### time_logs

Time worked on a task: a running timer or entered hours. The rate is copied when logged.
Main writer: `src/app/admin/tasks/actions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| task_id / user_id | int | Task and person | |
| started_at / ended_at / minutes | timestamptz / int | Time | |
| rate_cents | int | Rate at the time | money |

Links: none.

---

## 9. Settings and Jobs

### app_settings

Every Admin setting, as key and value. The live value is read here.
Main writer: `src/lib/settings.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| key | text | The setting (key) | |
| value | jsonb | Its value (may hold staff phone numbers for ring lists) | personal |
| updated_by | int | Who changed it | |

Links: none.

### config_versions

Every Admin setting change as a version: draft, live, replaced or discarded. Never edited or deleted.
Main writer: `src/lib/config-versions.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| key / value / previous | text / jsonb / jsonb | The setting, new and old value | |
| status / reason | text | draft, live, discarded or replaced (one draft per key) | |
| created_by / published_by / published_at | int / int / timestamptz | Who and when | |

Links: none.

### job_runs

Every run of a scheduled job, with retries and the result.
Main writer: `src/lib/jobs.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| name / ok / attempts | text / bool / int | Which job and how it went | |
| result / error | jsonb / text | Output or error | |

Links: none.

### error_log

Problems the code hit, kept 60 days and shown in System Status.
Main writer: `src/lib/error-log.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| where_ / message | text | Where and what | |
| order_id | int | Related order (not linked) | |

Links: none.

### site_visit_days

Website visit counts, daily totals only. No personal data.
Main writer: `src/lib/site-visits.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| day / kind | date / text | Day and count type (key) | |
| count | int | The total | |

Links: none.

### action_claims

Short "only once" claims (a double press, one auto-reply per sender). May be cleaned.
Main writer: `src/lib/action-claims.ts`.

| Column | Type | Meaning | Flag |
| --- | --- | --- | --- |
| key / expires_at | text / timestamptz | The claim and when it ends | |

Links: none.
