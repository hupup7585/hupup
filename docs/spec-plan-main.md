# Phase plan: Main (shared backend, database, inventory and availability engine, double-booking protection, pricing calculation order, overall architecture, APIs the future apps will need)

Prepared Dec 3, 2026 against branch `spec-main` (commit 9fa7af84). Nothing in the code was changed. **No new building from these documents starts until Abraham approves this plan** (Part 0).

Documents read in full:

| Short name | Document | Role |
|---|---|---|
| WF | Website-First Master Developer Specification v2.0, 12 pages | Controlling document for Phase 1 |
| CR | Complete Rental System Developer Specification v1.0, 52 pages, including Appendix A (the 849-feature checklist) | Broader reference |
| CA | Future Customer App, 7 pages | Future phase; only backend readiness is planned here |
| ED | Future Employee/Driver App, 7 pages | Future phase; only backend readiness is planned here |

Scope follows Part 2 of the Dec 2 instructions. Several areas moved to other sections:

| Moved area | New owner |
|---|---|
| Jewish calendar and Shabbos/Yom Tov logic, scheduled jobs, security, logs, backups | Other |
| Roles and permissions screens, the feature switch registry, quote screens | Admin |
| Phone screens and recordings | Phone Line |
| Payment records | Payments |

Main builds the data and the domain services; the section that owns the screen connects to them.

Column keys:

- **Phase:** P1 = Phase 1; FUT = future phase; DEC = needs Abraham's decision.
- **Status:** EXISTS / PARTIAL (partly built) / NEW / CONFLICT (with something live or decided) / QUESTION / COST / NOT CODE.
- **Risk:** high = money, double booking or data loss.
- **CONFLICT rule (Part 3):** today's behavior stays ON. The document's version is built beside it behind an Admin switch that starts OFF.
- **NEW features:** each gets its own switch, starting OFF, with a one-line ON/OFF description in Admin.

## 0. Progress (Main, Dec 3, 2026, 14:00 UTC)

| ID | State | Where |
|---|---|---|
| WF-12 | Built, Off (`orderFieldHistoryOn`) | `src/lib/order-field-history.ts`; live 12:46 |
| WF-16 | Built, Off (`accessoryStockCheck`) | `src/lib/accessory-stock.ts`; live |
| WF-17 | Built, Off (`orderStatusRulesOn`) | `src/lib/order-status-rules.ts`; live |
| WF-18 + WF-25 | Built by Admin, Off (`stockBlocksOn`) | `src/lib/stock-blocks.ts` (Main's own 0140 version was withdrawn) |
| WF-20 | Built by Admin, Off (`inspectOnReturnOn`, the plan's `requireReturnInspection`) | `src/lib/unit-care.ts` `awaitingInspection` |
| WF-21 | Built, Off (`uniformTenMinutePaymentHold`) | `src/lib/uniform-payment-hold.ts`, read in `linkHoldMinutes`, `websiteHold`, `websiteLinkHold`; 16:46 batch. Question for Abraham: with it on, do the Shabbos hold-over and the start-paying / add-minutes / declined-card extras still apply? Built as yes (today). |
| WF-23 | Built by Admin, Off (`stockViewOn`) | `src/lib/stock-view.ts`; Main found that grouped items showed too many free, fixed by Admin 96f8f489 (16:46) |
| WF-35 | Built, Off (`lockLinePricesWhenConfirmed`) | `src/lib/orders.ts` `pricesFrozen`; live |
| WF-36 | Built, Off (`priceTraceOn`) | `src/lib/price-trace.ts`, Admin order page "Why This Price"; 14:46 batch |
| CR-2 | Built, Off (`packagesOn`) | `src/lib/packages.ts`; live |
| CR-7 | Built, Off (`rentalBuffersOn`) | `src/lib/rental-buffers.ts`; live |
| WF-28, WF-29, WF-33, CR-14 (row 24) | Built, each Off: day and season prices (`durationPricingOn`), customer price lists (`customerPriceListsOn`), damage waiver (`damageWaiverOn`, Owner only, no line until its name is approved). Already existed (acceptance tests added): coupons (`couponsOn`), minimum order (`minOrderOn`), automatic fees (`autoFeesOn`) | `src/lib/rule-types/line-prices.ts` (hooked in `recalcSubtotal` and `quoteBooking`), `src/lib/rule-types/damage-waiver.ts` (hooked in `createOrderWithItems`); `tests/rule-types-*.test.ts` |
| CR-15 | Already existed | `phoneLinkHoldMinutes` 10, `adminLinkHoldMinutes` 25 (Nov 25), `timerCartHoldMinutes` 15 (Dec 2); the +4 on first open was replaced Nov 30 by the start-paying timer (`late-payment.ts`) |
| WF-34 | Built, Off (`taxCategoriesOn`, list `taxCategoryList`) | `src/lib/tax-categories.ts`; the item's category in `products.details` (no migration); untaxed part through Books B4's `untaxedCents` / `orderUntaxedCents`; Catalog "Tax Category"; order page "Taxable Amount · Non-Taxable Amount". Test `tests/wf34-tax-categories.test.ts` |
| WF-30 | Built, Off (`deliveryRulesOn`, `deliveryRulesOnly`, rules `deliveryRules`) | `src/lib/delivery-rules.ts`, read first in `deliveryQuote`; a rule is the whole charge (`bookingDeliveryCents`). Distance bands: locked placeholder `deliveryDistanceBandsOn` (Google Maps distance: free monthly allowance, then about $5 per 1,000 requests). Test `tests/wf30-delivery-rules.test.ts` |
| WF-6 (part) | Built | The deploy stops before migrating when a pending migration is dated too early (`scripts/migration-order-guard.ts`, Dec 3) |
| WF-6 (second half) | Built, not set (env `MIGRATE_AFTER_BUILD`, only `on` switches it) | `scripts/vercel-build.mjs`; trade-off in `docs/handover/deploy-order.md` |
| CR-4 | Built, Off (`orderArchiveOn`); delete lock already existed, Off (`ordersNoDeleteOn`, 0136) | `src/lib/order-archive.ts`, migration 0174; RESTRICT plan (not built) in `docs/cr4-restrict-plan.md` |
| CR-5 | Built, Off (`fractionalSpanOn`) | `src/lib/span-days.ts`, migration 0175 (`span_days_exact` beside `span_days`); fractional spans exist today (closed day 1.5) |
| WF-26 | Built, Off (`equipmentDetailsPublicOn`) | `src/lib/equipment-details-public.ts`, migration 0176 (`products.details_public`); details had no internal/public flag |

## 1. Counts

| | Taken | Exists | Partial | New | Conflict | Question | Cost | Not code | Phase 1 | Future | Decision |
|---|---|---|---|---|---|---|---|---|---|---|---|
| WF | 38 | 8 | 19 | 5 | 5 | 1 | 0 | 0 | 37 | 0 | 1 |
| CR | 32 | 5 | 9 | 10 | 1 | 3 | 2 | 2 | 20 | 7 | 5 |
| CA | 4 | 0 | 2 | 0 | 0 | 2 | 0 | 0 | 1 | 1 | 2 |
| ED | 6 | 0 | 4 | 1 | 0 | 1 | 0 | 0 | 1 | 4 | 1 |
| **Total** | **80** | **13** | **34** | **16** | **6** | **7** | **2** | **2** | **59** | **12** | **9** |

Not planned in any form, per Part 0: customer logins, customer access to internal records, and online self-service booking. Where a document asks for one, it is listed only as a decision (CR-30, CA-2, CA-4).

## 2. Items

When a requirement appears in several documents, it is listed once, under its highest-authority document. The others are cited ("+CR p9").

### 2a. WF: Website-First (controlling)

| ID | Page | Requirement | Phase | Status | Evidence (file:line) | What to build | Risk | Switch |
|---|---|---|---|---|---|---|---|---|
| WF-1 | 2 | One authoritative database and one set of server-side business rules | P1 | PARTIAL | One Postgres (`src/lib/db/index.ts:19`). The booking price is computed twice: the live quote `order-pricing.ts:186-256` mirrors the saved order `orders.ts:414-449` | One pricing pipeline used by both (CR-12) | medium | — |
| WF-2 | 2 (+CR p5 §3.2) | Website, Admin, POS, phone and future apps use the same API/domain services | P1 | PARTIAL | Shared `src/lib` functions called from server actions and `ivr/flow.ts`. `src/app/api` has webhooks and exports only (18 admin routes; no availability or order route) | Domain services (inventory, pricing, orders) that every channel calls | medium | — |
| WF-3 | 2, 10 test 9 | Never calculate authoritative price, tax or availability only in the browser | P1 | EXISTS | `quoteBooking` (`order-pricing.ts:190`), `checkBookable` (`availability.ts:223`). Tests: `tests/pricing.test.ts`, `tests/availability.test.ts` | — | low | — |
| WF-4 | 2, 11 test 15 (+CR p4, p18 §19, test 21) | Preview never uses production customer data or live payment/SMS credentials | P1 | CONFLICT | **Live:** previews share the live database (`docs/open-decisions-for-abraham.md:84,179`; `catalog-pdf.ts:53`). Only a build-time write guard exists (`scripts/db-guard.ts:7-10`) | Runtime guard on preview: refuse database writes, SMS and payments unless the preview has its own database. The free Neon project is created by Hark | high | env `PREVIEW_OWN_DATABASE` (OFF) |
| WF-5 | 2 | Secrets only in the environment | P1 | EXISTS | Encrypted key store (`api-keys.ts:5-15,59`) | — | low | — |
| WF-6 | 2 | Database migrations in source control | P1 | PARTIAL | `drizzle/0000-0123`, hand-written and additive (`package.json:11-12`). They run **before** the build check (`package.json:15`; open-decisions #22) | Run migrations only after typecheck and build pass; add an "every migration on an empty database" test | medium | — |
| WF-7 | 3 (+CR p5) | Store UTC, display in the business time zone | P1 | EXISTS | `timestamptz` (`schema.ts:200-201`); one time zone (`jewish-calendar.ts:43`) | — | low | — |
| WF-8 | 3 rule 9, 11 §19 (+CA p1, ED p1) | Documented, versioned API contracts so future apps reuse the same rules | P1 | NEW | No `/api/v1` and no API document | `/api/v1` for staff use (orders, customers, availability, quotes, deliveries, photos, status), with scoped keys, rate limits, audit and an OpenAPI file. Contract only; no app | medium | `apiV1On` (OFF) |
| WF-9 | 2 (+CR p4) | Prisma for schema and migrations | DEC | QUESTION | The live system uses Drizzle (`package.json`, `drizzle.config.ts`, 124 migrations) | See Q-1 | low | — |
| WF-10 | 4, 5 §4.3, 10 test 3 | Every website form creates a lead only: no booking, no hold | P1 | NEW (data) | No leads table among the 94 in `schema.ts`. Website phase 1 holds nothing (`website-hold.ts:2-3`) | `leads` table and `createLead()` service that never touches stock. Website connects the form; Admin builds the queue | medium | `leadsOn` (OFF) |
| WF-11 | 6 §4.4 (+CR p7-8 §6.2) | Quote drafts don't block stock unless a hold is explicitly created; quote versions preserved | P1 | NEW (data) | No quote entity. The explicit staff hold exists (`staff-hold.ts`; `ON_HOLD` `schema.ts:101`) | `quotes` and `quote_versions` (immutable snapshot) with an optional hold through the existing staff hold. Admin builds the screens. Who may create a hold: see D-1 | medium | `quotesOn` (OFF) |
| WF-12 | 6 §4.4 (+CR p6 §4.1) | Order edits show who changed what and when | P1 | PARTIAL | Status history trigger (`schema.ts:1735-1747`), Placed By (`schema.ts:133-135`), hand-price audit (`hand-price.ts:79`). Item, date and address edits are not diffed | Before/after row for every order write in the order service | medium | — |
| WF-13 | 6 §4.4 (+CR p6 §4.1) | Warning if another employee is editing the same order | P1 | NEW | No version column on `orders` (`schema.ts:112-205`) | `orders.version`; every write is compare-and-set; a stale save is refused with "changed by X at Y". Warn or lock: see D-6 | high | `orderEditConflictCheck` (OFF) |
| WF-14 | 6 §4.4 | Order number unique and never reused | P1 | EXISTS | Serial id + offset (`order-number.ts`; `schema.ts:115`); no order delete path | — | low | — |
| WF-15 | 6 §5 (+CR p7) | Serialized units and quantity-based stock | P1 | EXISTS | `equipment_units` (`schema.ts:1689-1709`), `syncQuantity` (`units.ts:31-35`). Test: `tests/units.test.ts` | — | low | — |
| WF-16 | 6-7 §5 (+CR p8 §5.4, p19 test 9) | Track accessories and components; required accessories count in availability and the pick list | P1 | NEW | Not modelled. Only stock groups and laser pools share stock (`availability.ts:134-216`) | `product_components` (item needs N of component X); counted in `checkBookable` and locked in `lockStock` | high | `accessoryStockCheck` (OFF) |
| WF-17 | 6 §5 (+CR p7 §5.3) | Stock statuses: available, held, reserved, preparing, out, returned pending inspection, cleaning, maintenance, damaged, missing, retired | P1 | PARTIAL | Order statuses (`schema.ts:92-105`); unit statuses available/maintenance/damaged/missing/unavailable (`schema.ts:1686`) | Add the missing statuses and an allowed-transition map enforced in the order and unit services | medium | — |
| WF-18 | 6 §5 (+CR p6 §5.1) | Availability counts confirmed bookings, holds, buffers, maintenance, damage, missing and shared components | P1 | PARTIAL | Bookings and holds (`availability.ts:26-31`); out-of-service units (`units.ts:13`); stock groups and laser pools. Missing: dated blocks, buffers (CR-7), accessories (WF-16) | `availability_blocks` table read by `getUsage` | high | — |
| WF-19 | 6 §5, 10 test 6 (+CR p3, p6, p19 test 7, CA p2) | A rental blocks the event day **and the following day** for pickup and recovery | P1 | CONFLICT | **Live (Abraham, Nov 24):** the pickup day is free for a new booking; a Friday rental holds Fri + Shabbos and Sunday is free (`availability.ts:8-16,96-132`). Tests: `tests/deep-check-1128-s13-pickup-day.test.ts`, `tests/availability.test.ts` | Switch: count the pickup day in `usedOn` and `bookableQty` and in the laser pools (`availability.ts:203`) | high | `blockPickupDay` (OFF) |
| WF-20 | 6 §5 (+CR p19 test 8, ED p3 §9) | Returned equipment is unavailable until inspected | P1 | CONFLICT | **Live:** `PICKED_UP` frees the unit at once (`availability.ts:22`); there is no inspection step | `RETURNED_INSPECTION` status that keeps the unit counted until staff clear it | high | `requireReturnInspection` (OFF) |
| WF-21 | 6 §5, 10 test 8 (+CR p3, p19 test 3, CA p3) | A 10-minute payment hold; expiry releases stock; a late payment never double-books | P1 | CONFLICT | **Live:** phone cart 15 minutes (`orders.ts:14-20`), phone payment link 10 (`orders.ts:22`), Admin payment link 25 (`orders.ts:24`), +4 minutes when a link is first opened (`linkOpenedAt`, `schema.ts`), links held over Shabbos (`availability.ts:54-57`). The late-payment part already EXISTS: re-check, then `NEEDS_ATTENTION` if taken (`orders.ts:764-777`). Tests: `tests/pos-link-hold.test.ts`, `tests/reserve.int.test.ts:47` | Switch: every hold created by a payment step lasts 10 minutes | high | `uniformTenMinutePaymentHold` (OFF) |
| WF-22 | 6 §5, 10 test 7 (+CR p3, p7 §5.2, p18 tests 1-2, CA p3) | Availability check and reservation are one atomic operation; of two requests for the last unit, exactly one succeeds | P1 | EXISTS | `lockStock` FOR UPDATE in id order (`stock-lock.ts:16-37`); re-check inside the transaction (`orders.ts:124-150`); `unit_bookings` unique (`schema.ts:1732`). Tests: `tests/reserve.int.test.ts:23` (skipped without a database; see CR-18), `tests/deep-check-0600-k2-locks.test.ts` | — | high | — |
| WF-23 | 6 §4.4, §5 (+CR p6 §5.1) | Show total, booked, held, unavailable and available quantities, conflicts and alternatives | P1 | PARTIAL | `Usage` = event/pickup/between/held (`availability.ts:33-42`); `checkBookable` returns one number (`availability.ts:223-245`); `alternatives.ts` | `availabilityBreakdown(product, dates)` returning all five numbers; Admin shows it | medium | — |
| WF-24 | 6 §5 | Prevent negative stock | P1 | EXISTS | `availability.ts:109`, `orders.ts:150` | — | low | — |
| WF-25 | 6 §5 (+CR p6-7) | Authorized manual inventory block with reason and audit | P1 | PARTIAL | Unit status change with reason and history (`units.ts:87-103`, `schema.ts:1711-1719`). Whole unit only, no end date; items without units can't be blocked | Dated blocks (WF-18 table) for any item or unit, with reason, who and when | medium | — |
| WF-26 | 6 §5 (+CR p8 §5.4) | Equipment-specific data (blower, anchoring, wind limit, laser set parts, paddle boat id) | P1 | PARTIAL | Dimensions (`drizzle/0072_item_dimensions.sql`); unit fields (`schema.ts:1689-1705`) | Typed `product_attributes` with a public/internal flag | low | — |
| WF-27 | 7 §6 (+CR p9 §7, §7.2) | Server-side pricing engine with **versioned** rules | P1 | PARTIAL | Rules live in code: laser and paddle (`orders.ts:198-330`), offers (`offers.ts`), delivery (`delivery-flat.ts`). Settings history exists (`config_versions`, `schema.ts:1967`), but orders don't record which version priced them | `price_rules` with versions; each line keeps rule id and version | high | — |
| WF-28 | 7 §6 (+CR p9) | Hourly, daily, weekly, monthly, overnight, weekend, seasonal, holiday, time-of-day and customer-type pricing | P1 | PARTIAL | Per-day price, `span_days` (`schema.ts:182`), Thu–Sun (`order-pricing.ts:230`), paddle tiers, customer discounts (`schema.ts:1908`) | Rule types inside WF-27, each OFF until set | medium | `pricingRuleTypes` (OFF) |
| WF-29 | 7 §6 | Item prices, customer-specific rates, authorized one-order override | P1 | PARTIAL | One-order override with reason and audit (`hand-price.ts:49-85`); no customer price list | Customer × item price list | medium | `customerPriceLists` (OFF) |
| WF-30 | 7 §6 (+CR p9) | Delivery fee by town, ZIP, distance, per mile or flat; delivery and pickup one combined fee | P1 | PARTIAL | Zone map + one flat fee per booking (`delivery-flat.ts:1-17`; the combined fee exists). No distance or per-mile rules, minimum order or free threshold | Rule types in the delivery quote, using no paid map service | low | — |
| WF-31 | 4, 7 §6 (+CR p3) | Delivery $10 Kiryas Joel / $15 surrounding | P1 | CONFLICT | **Live (Nov 27):** bounce $10/$15 (`settings.ts:120,144`); laser $15/$20; each extra paddle boat +$5; ocean balls $0 (`delivery-flat.ts:6-12`). Test: `tests/delivery-flat.test.ts` | Switch: one $10/$15 two-zone fee for every booking | medium | `deliveryTwoZoneOnly` (OFF) |
| WF-32 | 7 §6 | Setup is never assumed | P1 | EXISTS | Not offered unless a Setup service exists (`setup-addon.ts:5-8`). Test: `tests/setup-addon.test.ts` | — | low | — |
| WF-33 | 7 §6 (+CR p9) | Discounts, coupons, minimum order, free-delivery threshold, fees and damage waiver configurable | P1 | PARTIAL | Offers, customer discounts, one-discount rule (`discount-combine.ts`); automatic added fees are not connected (`fees-tax.ts:94-113`); no coupons, minimum order or waiver | Rules inside WF-27, each OFF | medium | `couponsOn`, `minimumOrderOn`, `damageWaiverOn` (OFF) |
| WF-34 | 7 §6 (+CR p9) | Tax categories, exemptions, certificates, jurisdiction and rounding configurable; no guessed rate | P1 | PARTIAL | Zone and county rates (`fees-tax.ts:66-81`), exempt orders (`tax_exempt`), rounding (`pricing.ts:78-91`), 8.125% set by the Owner (`settings.ts:453`). No per-item tax category; delivery is always taxed (`pricing.ts:61`) | `tax_category` on items and services; tax per line | high | `taxCategoriesOn` (OFF) |
| WF-35 | 7 §6, 10 test 9 (+CR p9, p19 test 10) | Price snapshot on every quote/order; later price changes never rewrite confirmed orders | P1 | PARTIAL | Lines and totals are stored, **but** every recalculation rewrites laser and paddle line prices from today's price and settings, with no paid/confirmed guard (`orders.ts:370-381,414`) | Freeze line prices once an order is confirmed or has money on it (services already do this: `lockServices`) | high | `lockLinePricesWhenConfirmed` (OFF) |
| WF-36 | 7 §6 (+CR p9 §7.2) | Staff "why this price?" breakdown | P1 | PARTIAL | `offer_note`, hand-price reason, `pay-breakdown.ts`; no rule id, inputs or time | A price trace (JSON) per line and total, written by CR-12 | medium | — |
| WF-37 | 7 §6 | Reason and permission for manual price or tax override | P1 | PARTIAL | Price: reason + Owner switch + audit (`hand-price.ts:49-85`). Tax: only the exempt toggle (`tax-exempt.ts:45`) | Tax-amount override service with reason, permission and audit (Admin builds the screen) | low | `taxOverrideOn` (OFF) |
| WF-38 | 9 §13, 10 test 10 (+CR p4, p17, p19 test 12, ED p2) | Permissions enforced in server data queries and APIs; drivers never receive financial data | P1 | PARTIAL | `requireAdmin/Owner/Staff` (`auth.ts:545-572`), `can()` (`staff-perms.ts:35`); `tests/roles-permissions.test.ts`. No sweep of every server action; no driver-redaction rule in the data layer | Role scopes inside the domain services and `/api/v1`; a test that walks every action with every role (Admin owns the role screens) | high | — |

### 2b. CR: Complete Rental System (items not already under WF)

| ID | Page | Requirement | Phase | Status | Evidence | What to build | Risk | Switch |
|---|---|---|---|---|---|---|---|---|
| CR-1 | 5 §3.2 | Separate modules for inventory, pricing, orders, payments, documents, notifications, routing, customers, reports and audit | P1 | PARTIAL | About 400 flat files in `src/lib`; `orders.ts` mixes pricing (laser/paddle) and payments (`markPaid`, `orders.ts:715`) | Move into `src/domain/<module>` with no behavior change | medium | — |
| CR-2 | 5 §4, 8 §5.4 (checklist 240-249) | Packages/bundles; availability comes from the contents; a shared accessory is never over-used | P1 | NEW | No package entity | `packages` + `package_items`, checked through WF-16 | high | `packagesOn` (OFF) |
| CR-3 | 5 §4, 8 §6.3 (+WF p5 §4.2) | Organization accounts, multiple contacts, phones and addresses, reusable venues | P1 | NEW (data) | `customers` has one name/phone/email/address (`schema.ts:65-89`); no organizations or venues | `organizations`, `customer_contacts`, `customer_addresses`, `venues` (Admin builds the screens) | medium | — |
| CR-4 | 6 §4.1 | Foreign keys protect financial and rental history; archive instead of delete | P1 | PARTIAL | `order_items`, `order_services` and `order_status_history` are ON DELETE CASCADE (`schema.ts:220,241,1743`); no archive column | RESTRICT on history; `archived_at` | medium | — |
| CR-5 | 6 §4.1 | Money never in floating point | P1 | PARTIAL | Integer cents everywhere, except `span_days` `real`, used as a charge multiplier (`schema.ts:182`) | `numeric(5,2)` | low | — |
| CR-6 | 6 §5.1 (checklist 127-128) | Reserved period can differ from the charged period | P1 | EXISTS | Friday holds Shabbos without charging it (`availability.ts:13-14`), `span_days`. Test: `tests/rental-days.test.ts` | — | low | — |
| CR-7 | 6 §5.1 (+WF p6 "operational buffers"; checklist 256-258) | Setup, travel and cleaning buffers, globally and per order | P1 | NEW | None in `getUsage` | Buffer settings feeding the WF-18 blocks | medium | `rentalBuffersOn` (OFF) |
| CR-8 | 7 §5.1 (checklist 261-262) | Show alternatives; never substitute automatically | P1 | EXISTS | `alternatives.ts`; taken items offered nearest options (`schema.ts:140-142`). Test: `tests/extra-check-hp-nov27.test.ts` | — | low | — |
| CR-9 | 7 §5.2 | Holds have an expiry; expired holds are ignored and cleaned up | P1 | EXISTS | `availability.ts:26-31`; `releaseExpired` (`orders.ts:672-709`). Test: `tests/reserve.int.test.ts:47` | — | low | — |
| CR-10 | 7 §5.2, 19 test 4 | Webhook retries never create a second booking or allocation | P1 | EXISTS | `markPaid` locks the order row and checks the reference (`orders.ts:715-747`). Test: `tests/deep-check-a3-markpaid-locked.test.ts` | — | low | — |
| CR-11 | 8 §6.1, 19 test 6 (checklist 296-297, 307-309) | Reschedule releases old dates only after the new dates are reserved atomically; multi-day orders | P1 | PARTIAL | `editOrderItems` in one locked transaction (`orders.ts:549-590`); payment groups for several days. Tests: `tests/edit-order.test.ts`, `tests/q23-edit-order-additions.test.ts`. No date-change race test | `changeOrderDates()` service + test in CR-18 | medium | — |
| CR-12 | 9 §7.1 | Calculation order: base → duration/seasonal/customer rules → item overrides → services/accessories → delivery and fees → eligible discounts → taxable basis → tax → deposit/schedule → balance; documented and tested | P1 | CONFLICT | **Live:** line price → laser/paddle repricing (`orders.ts:370-381`) → hand price **or** one best offer on rentals only (`orders.ts:415-430`) → flat delivery, first day of a group only (`order-pricing.ts:97-106`) → staff services (`order-pricing.ts:108-109`) → tax = rate × (rentals + delivery) + services tax, rounded per day or per booking (`pricing.ts:57-63`, `order-pricing.ts:133-151`) → total → no deposit step (`deposit-rules.ts:9`) → balance (`balance-due.ts`). Totals match today only because discounts never touch delivery or services | One `priceOrder()` pipeline in the document's order, each step logged (WF-36); a sequence test with every step non-zero | high | `pricingOrderSpec71` (OFF) |
| CR-13 | 9 §7 | Totals show subtotal, each fee, discount, taxable subtotal, tax by jurisdiction and category, deposit, paid, balance and credit | P1 | PARTIAL | `schema.ts:150-185` lacks taxable subtotal, tax breakdown, deposit and credit | Breakdown columns written by CR-12 | medium | — |
| CR-14 | 9 §7 (checklist 150-167) | Surface, sandbag, setup/teardown, attendant, waiver, minimum-order and holiday fees | P1 | PARTIAL | Added fees list; automatic fees "Needs Claude to connect" (`fees-tax.ts:94-113`) | Connect them as steps in CR-12 | medium | `automaticFeesOn` (OFF) |
| CR-15 | 16 §14 | Configuration records instead of hard-coded values | P1 | PARTIAL | Hold minutes in code (`orders.ts:22,24`) | Move to settings with the same defaults | medium | — |
| CR-16 | 18 §19 | Never confirm from cached availability | P1 | EXISTS | Fresh read inside the transaction (`orders.ts:150`) | — | low | — |
| CR-17 | 18 §19 (checklist 333, 836, 847) | Outage procedure: record offline orders and holds; reconcile without double booking | P1 | NEW | — | Offline-order import that runs every line through `reserveInTx` and lists conflicts; written runbook | medium | — |
| CR-18 | 18-19 §21 tests 1-2, 6-10 | Concurrency tests run automatically against a real Postgres | P1 | PARTIAL | `tests/reserve.int.test.ts:8-10` is skipped without `DATABASE_URL`; there is no POS-vs-phone race test and no shared-accessory test | CI job with a Postgres service container running every `*.int.test.ts`, plus the missing scenarios | high | — |
| CR-19 | 19 §22-23 (+WF p11 §16-17) | ERD, data dictionary, API documentation, environment map | P1 | NOT CODE | None in `docs/` | Generate from `schema.ts` and the WF-8 contract | low | — |
| CR-20 | 9 §7 (+WF p7) | Tax setup reviewed by the business's tax professional | P1 | NOT CODE | — | Abraham's accountant | medium | — |
| CR-21 | 5 §3.2 | Store the event location's time zone when it differs | FUT | NEW | One business time zone | `orders.event_tz` | low | — |
| CR-22 | 5-6 §4, 12 §12 (+ED p4 §11) | Vehicles, routes, crews, vendors/POs and integration events in the data model | FUT | NEW | Only driver ids on the order (`schema.ts:143-144`) | Tables when the delivery planner or driver app is approved | low | — |
| CR-23 | 7 §5.1 (checklist 264-267, 277, 826-829, 834) | Sub-rentals, vendor stock, several warehouses or locations, transfers | FUT | NEW | — | Later | low | — |
| CR-24 | 8 §6.1 (checklist 295) | Recurring orders | FUT | NEW | — | Later | low | — |
| CR-25 | 9 §7 (checklist 148-149) | Delivery methods: customer pickup and staffed service, each with its own fee | FUT | NEW | Delivery only | Later | low | — |
| CR-26 | 18 §18 (checklist 794) | Outbound webhooks | FUT | NEW | — | Later | low | — |
| CR-27 | checklist 354-366 | Schedule rules: minimum notice, maximum advance, slots, fixed durations, schedule profiles | FUT | PARTIAL | Same-day cut-off (`jewish-calendar.ts:444`) | Later | low | — |
| CR-28 | 17-18 §18 (checklist 789, 792-793) | Public API for other systems (availability, pricing, customers, orders) | DEC | QUESTION | — | See Q-2 / D-2 | medium | — |
| CR-29 | checklist 259 | Allow booking beyond stock for some items (sub-rent) | DEC | QUESTION | Live: never more than stock (`availability.ts:109`) | See Q-3 / D-3 | high | — |
| CR-30 | 3 "Website current operating mode", 21 §22 phase 6 (checklist 636-641) | Engine able to support cart, checkout and instant online booking | DEC | QUESTION | Website phase 1 holds nothing (`website-hold.ts:2-3`) | **Not planned** (Part 0). See D-4 | medium | — |
| CR-31 | 19-20 §24 | Vercel Pro hosting | DEC | COST | The account is on Hobby (CLAUDE.md) | Section 6 | medium | — |
| CR-32 | 20 §24 | Neon paid plan when the free tier is outgrown | DEC | COST | Free tier today | Section 6 | medium | — |

### 2c. CA: Future Customer App (backend readiness only; the app is not built)

| ID | Page | Requirement | Phase | Status | Evidence | What to build | Risk |
|---|---|---|---|---|---|---|---|
| CA-1 | 1 §1, 2 §7 | The app would use the same availability, pricing and order engine | P1 | PARTIAL | Depends on WF-2 and WF-8 | Nothing beyond WF-2 and WF-8 | medium |
| CA-2 | 1-2 §2 | Customer accounts, separate from staff | DEC | QUESTION | — | **Not planned** (Part 0). Only design rule: `/api/v1` scopes are staff-only today | low |
| CA-3 | 3 §8 | Customer-facing status words mapped from internal statuses | FUT | PARTIAL | Internal statuses only | Mapping when the app is approved | low |
| CA-4 | 2 §5, 7 §21 | Owner chooses: (a) catalogue + inquiry, (b) request-to-book, (c) full self-service | DEC | QUESTION | — | See Q-4. Nothing is built | medium |

### 2d. ED: Future Employee/Driver App (backend readiness only; the app is not built)

| ID | Page | Requirement | Phase | Status | Evidence | What to build | Risk |
|---|---|---|---|---|---|---|---|
| ED-1 | 1 §1 | Same backend; never a separate inventory count | P1 | PARTIAL | Depends on WF-2 and WF-8 | WF-8 | medium |
| ED-2 | 1 §3 | Device and session records, remote revocation, re-authentication for sensitive actions | FUT | PARTIAL | `known_devices` (`schema.ts:1503`), `sign_ins` (`:1474`), `revokeSessions` (`auth.ts:586`) | Re-authentication later (Other owns security) | low |
| ED-3 | 2 §6 | Job status changes only from a valid state, audited, no duplicate completion | FUT | PARTIAL | `delivery_events` (`schema.ts:1669-1683`); no transition guard | Transition map from WF-17 | medium |
| ED-4 | 5 §14 | Offline sync with idempotency keys; never overrides a later server change | FUT | NEW | — | Idempotency-key table + WF-13 versions | medium |
| ED-5 | 4 §10 | Photos tied to order, task, staff, time and type; upload retry without duplicates | FUT | PARTIAL | `delivery_photos` has order, stop, key and taken-by (`schema.ts:1825-1839`); no photo type and no client upload id | Add `photo_type` and `client_upload_id` (unique) | low |
| ED-6 | 1 §1, 6 §19 | PWA, cross-platform or native | DEC | QUESTION | — | See Q-5 | low |

## 3. Conflicts with live or decided behavior

Today's behavior stays ON. The document's version is built beside it behind a switch that starts OFF.

| ID | Document and page | What the document says | What is live | Switch |
|---|---|---|---|---|
| WF-4 | WF p2 rule 4; CR p4, p18 | Preview never touches production data | Previews share the live database | `PREVIEW_OWN_DATABASE` |
| WF-19 | WF p6, p10 test 6; CR p3, p6 | Block the event day **and** the next day | The pickup day is free for a new booking (Nov 24) | `blockPickupDay` |
| WF-20 | WF p6; CR p19 test 8 | Unavailable until inspected after return | Free as soon as it is picked up | `requireReturnInspection` |
| WF-21 | WF p6; CR p3 | 10-minute payment hold | Phone link 10, Admin link 25, phone cart 15, +4 minutes on first open, held over Shabbos | `uniformTenMinutePaymentHold` |
| WF-31 | WF p4, p7; CR p3 | $10 Kiryas Joel / $15 surrounding | Laser $15/$20, extra paddle boat +$5, ocean balls $0 | `deliveryTwoZoneOnly` |
| CR-12 | CR p9 §7.1 | Discounts after services and fees; deposit before balance | Discount on rentals before delivery and services; no deposit step | `pricingOrderSpec71` |

## 4. Questions for Abraham

| Q | Item | Question and options |
|---|---|---|
| Q-1 | WF-9 | Both documents name Prisma; the system uses Drizzle. **(a)** Keep Drizzle (recommended: switching gives no gain and risks the live database). **(b)** Move to Prisma. **(c)** Use Prisma only for new tables (not advised: two tools on one database). |
| Q-2 | CR-28 | API for outside systems. **(a)** Staff/future-app API only (WF p3). **(b)** Also a read-only availability and catalogue feed for outside sites. **(c)** Full public API with keys for orders and customers (CR p17-18). |
| Q-3 | CR-29 | Booking beyond stock. **(a)** Never (live today). **(b)** Allowed only for items the Owner marks "can sub-rent", Owner only. **(c)** Allowed for staff with a warning. |
| Q-4 | CA-4 | Future customer app model. **(a)** Catalogue and inquiry only. **(b)** Request-to-book, with staff confirming. **(c)** Full self-service. Nothing is built until you choose. |
| Q-5 | ED-6 | Future staff/driver app. **(a)** Phone web app (PWA, no store cost; Hark's suggestion). **(b)** Cross-platform store app. **(c)** Native iOS and Android. |
| Q-6 | CA-2 | Customer accounts in a future app. **(a)** None. **(b)** Household accounts. **(c)** Household and organization accounts. Not planned until approved. |
| Q-7 | CR-30 | Should the booking engine be prepared for online self-service later? **(a)** No. **(b)** Only the internal capability, nothing on the website. **(c)** Plan it as a later phase. Nothing is built in any form until approved. |

## 5. Differences between the documents (not built until Abraham approves)

| D | First side (document, page, what it says) | Second side (document, page, what it says) |
|---|---|---|
| D-1 | WF p6 §4.4: quote drafts don't block stock "unless a temporary hold is **explicitly created**" (staff choose per quote) | CR p7 §5.3: "Quote Sent: optional temporary quote hold **only if owner enables it**" (an Owner setting) |
| D-2 | WF p3 rule 9: APIs and versioned contracts **for the future employee/customer apps** | CR p17-18 §18 and checklist 792-793: a **public API** for other systems (availability, pricing, customers, orders), outbound webhooks, Zapier |
| D-3 | WF p6 §5: "Prevent negative stock"; "only one can succeed" | CR checklist 259 (p31): "Shortage threshold / allow overbooking, booking beyond stock for certain items" |
| D-4 | WF p1, p12 §19: no cart, checkout or self-service booking in Phase 1 | CR p3: "the internal quote/order/availability engine must nevertheless be capable of supporting those features"; CR p21 §22 phase 6: optional cart/checkout/portal |
| D-5 | WF p8 §8: drivers use a **browser view** in Phase 1; the app is future | CR p12 §12 and p18 §19: drivers get a **mobile-first portal/PWA**; ED p1: the Owner chooses PWA, cross-platform or native before any build |
| D-6 | WF p6 §4.4 and CR p6 §4.1: show a **conflict warning** when two staff edit one order | CR checklist 325 (p34): "Lead lock (stop others editing)", i.e. a **lock** |
| D-7 | WF p2 §2: Cloudflare for domain/DNS "and **potentially** R2" | CR p4 §3.1: "Cloudflare R2 **preferred** OR Vercel Blob if simpler" (live: R2 for photos, `schema.ts:1824`) |

## 6. Estimated costs (Main)

None of the Phase 1 work below needs a paid service.

| Item | Purpose | Price | Needs his yes? |
|---|---|---|---|
| Postgres concurrency tests in CI (CR-18) | Prove "only one booking wins" on every push | GitHub Actions: free for public repos; private repos on GitHub Free include 2,000 minutes a month (about 3-5 minutes a run) | No, if it stays in the free minutes |
| Separate preview database (WF-4) | Previews stop touching live data | Neon Free plan: $0 (a second free project) | No (free) |
| Vercel Pro (CR-31) | CR p19 says Hobby is for personal, non-commercial use; Pro is the plan for a business | $20 per month per member (CR p19 §24) | **Yes** |
| Neon paid plan (CR-32) | Only when the free limits are reached | Usage-based. CR p20 gives no fixed price; check neon.tech/pricing at the time | **Yes** |
| Public API, outbound webhooks, maps-based delivery rules | Not planned in Phase 1 | — | — |

## 7. Phase 1 implementation checklist, timeline and acceptance tests

Order (Part 6): Website-First items first, highest risk first: double booking and inventory, availability, pricing order, money safeguards, then the rest. CR items follow, then readiness for the future apps.

Days are rough working days for one session. **Total: about 49 working days**, built in the order below. Each row ends with "tests pass → next 2-hourly merge". EXISTS rows need no build; their test is already there and is listed so Abraham can see the proof.

| # | ID | Work | Days | Acceptance test (plain English) |
|---|---|---|---|---|
| 1 | CR-18 | Run the Postgres race tests automatically; add a POS-vs-phone race | 1 | Two bookings for the last bounce house start at the same moment, one from the phone and one from Admin: exactly one is booked and the other gets "not available". This runs on every push. |
| 2 | WF-22 | (exists) atomic reserve | 0 | Same test as #1. |
| 3 | WF-35 | Freeze line prices once an order is confirmed or paid | 1 | Raise the laser price in the Catalog: a paid order keeps its old price; a new quote shows the new price. |
| 4 | WF-19 | `blockPickupDay` switch | 1.5 | Switch ON: a Sunday booking blocks Sunday and Monday, so a Monday booking of the only unit is refused. Switch OFF: today's result. |
| 5 | WF-20 | `requireReturnInspection` switch and status | 1.5 | Switch ON: after "Picked up" the unit can't be booked until staff press "Inspected". Switch OFF: free at once, as today. |
| 6 | WF-21 | `uniformTenMinutePaymentHold` switch | 1 | Switch ON: an Admin payment link holds the items exactly 10 minutes, then they are free. Switch OFF: 25 minutes, as today. |
| 7 | WF-18 + WF-25 | Dated availability blocks with reason and audit | 2 | Block 1 bounce house Dec 10-12 with "torn seam": those days show one fewer; the Activity log shows who, when and why; Dec 13 is normal. |
| 8 | WF-16 | Accessory stock in availability and locks (`accessoryStockCheck`) | 2.5 | With 2 blowers and 3 houses that each need a blower, a third house on the same day is refused for "no blower". |
| 9 | CR-2 | Packages counted by their contents (`packagesOn`) | 2 | Two packages that share the only maze can't both be booked for the same day. |
| 10 | CR-7 | Buffers (`rentalBuffersOn`) | 1 | A 1-day cleaning buffer on paddle boats blocks the day after pickup too. |
| 11 | WF-23 | Availability breakdown | 1 | For Dec 10, the engine reports total 5, booked 2, held 1, blocked 1, available 1. |
| 12 | WF-13 | Edit-conflict check (`orderEditConflictCheck`) | 1.5 | Two staff open the same order; the second save says "changed by Leah at 3:04 PM" and nothing is overwritten. |
| 13 | WF-12 | Field-by-field order edit history | 1 | Change an order's address: its history shows the old and new address, who changed it and when. |
| 14 | WF-17 | Missing statuses and allowed transitions | 1.5 | An order can't jump from Held to Picked Up; the refusal is logged. |
| 15 | CR-12 | One pricing pipeline in the document's order (`pricingOrderSpec71`) | 3 | One order with every step (item, override, service, delivery, fee, discount, tax, deposit): each step's amount matches a hand calculation. Switch OFF: today's totals to the cent. |
| 16 | WF-27 | Versioned price rules stored on each line | 2 | An order shows "priced by rule Laser add-on v3"; changing the rule makes v4 and the old order still says v3. |
| 17 | WF-34 | Tax categories (`taxCategoriesOn`) | 1.5 | A non-taxable item on a taxed order adds no tax; the totals show taxable and non-taxable parts. |
| 18 | WF-36 | "Why this price" trace | 1 | Staff open an order and see each step with its rule and amount. |
| 19 | CR-13 | Total breakdown fields | 0.5 | The order shows subtotal, fees, discounts, taxable subtotal, tax, deposit, paid and balance, adding up to the cent. |
| 20 | WF-37 | Tax override with reason (`taxOverrideOn`) | 0.5 | Without permission the override is refused; with it, a reason is required and logged. |
| 21 | WF-38 | Role scopes in services; driver redaction test | 2 | A Delivery login asking for an order gets no prices, balances or payments, also by direct request. |
| 22 | WF-4 | Preview isolation guard | 1 | On a preview without its own database, saving an order or sending a text is refused with a clear notice. |
| 23 | WF-31 | `deliveryTwoZoneOnly` switch | 0.5 | Switch ON: laser tag in Kiryas Joel pays $10 delivery. Switch OFF: $15, as today. |
| 24 | WF-28, WF-29, WF-33, CR-14 | Rule types: duration, customer price lists, coupons, minimum order, waiver, automatic fees (each OFF) | 4 | Each rule ON changes only the orders it targets; all OFF gives today's totals to the cent. |
| 25 | WF-30 | Delivery rule types (no paid maps) | 1 | A ZIP rule prices a ZIP exactly as set; an address outside every rule still gets no price. |
| 26 | WF-10 | Leads table and service (`leadsOn`) | 1 | A website inquiry creates a lead; stock for that date is unchanged. |
| 27 | WF-11 | Quotes and versions (`quotesOn`) | 2 | Changing a quote makes version 2; version 1 is unchanged; stock is unchanged unless a hold was made. |
| 28 | CR-3 | Organizations, contacts, addresses, venues | 1.5 | One school with two contacts and two venues; an order links to the school and one venue. |
| 29 | WF-1, WF-2, CR-1 | Domain service layer (no behavior change) | 3 | The full test suite passes unchanged; the phone, Admin and website call the same `orders`, `inventory` and `pricing` services. |
| 30 | WF-8, CA-1, ED-1 | `/api/v1` contract and staff endpoints (`apiV1On`) | 3 | With the switch OFF every `/api/v1` call is refused. ON: a staff key gets today's availability and the same price as Admin, and a driver key gets no money fields. |
| 31 | CR-11 | `changeOrderDates()` with race test | 1 | Moving an order to a full day is refused and the old day stays booked; moving to a free day frees the old day only after the new one is taken. |
| 32 | CR-4 | RESTRICT deletes on history; archive | 0.5 | Trying to delete an order with history is refused; archiving hides it and keeps everything. |
| 33 | CR-15 | Hold minutes into settings (same defaults) | 0.5 | Admin shows 10/25/15; changing 25 to 20 changes the next Admin link only. |
| 34 | CR-5 | `span_days` to numeric | 0.25 | A 1.5-day span charges exactly 1.5 × the price, to the cent. |
| 35 | WF-6 | Migrations after the build check; empty-database migration test | 0.5 | A broken build leaves the live database untouched; every migration runs on an empty database. |
| 36 | WF-26 | Typed equipment attributes | 1 | A blower requirement saved as internal never appears on the website. |
| 37 | CR-17 | Outage import and runbook | 1 | Importing three paper orders books two and lists the third as "taken"; nothing is double-booked. |
| 38 | CR-19, CR-20 | ERD, data dictionary, API document; tax professional review | 1 (+ his accountant) | The documents exist in `docs/` and match the schema. |

EXISTS items in Phase 1, with the test that proves each:

| ID | Proof |
|---|---|
| WF-3 | `tests/pricing.test.ts` |
| WF-5 | Keys page encryption |
| WF-7 | Time zone in the Shabbos and calendar tests |
| WF-14 | Serial order id |
| WF-15 | `tests/units.test.ts` |
| WF-24 | `tests/availability.test.ts` |
| WF-32 | `tests/setup-addon.test.ts` |
| CR-6 | `tests/rental-days.test.ts` |
| CR-8 | `tests/extra-check-hp-nov27.test.ts` |
| CR-9 | `tests/reserve.int.test.ts` |
| CR-10 | `tests/deep-check-a3-markpaid-locked.test.ts` |
| CR-16 | Fresh read inside the transaction |

## 8. Backend readiness for the future apps (data and APIs)

| Area the apps need | What exists | Gap | Plan |
|---|---|---|---|
| Orders | `orders`, `order_items`, `order_services`, status history trigger (`schema.ts:112-260,1735`) | No API, no version field, no idempotency keys, incomplete status set | WF-8, WF-13, WF-17, ED-4 |
| Customers | `customers`: one phone, email and address (`schema.ts:65-89`); consents; discounts | No organizations, contacts, multiple addresses or venues | CR-3 |
| Availability | `checkBookable` and `reserveInTx` with locks (`availability.ts`, `orders.ts`, `stock-lock.ts`) | One number only; no accessories, packages, blocks or buffers; not callable over an API | WF-23, WF-16, CR-2, WF-18, CR-7, WF-8 |
| Pricing | `quoteBooking`, `ensurePriced` (`order-pricing.ts`) | Two copies; no rule versions or trace | CR-12, WF-27, WF-36 |
| Deliveries | Driver ids on orders (`schema.ts:143-144`), `delivery_events` stages (`schema.ts:1669`) | No vehicles, routes, crews or job acceptance | CR-22 (future) |
| Staff | `admin_users`, roles, permission overrides, sessions, devices (`schema.ts:491-547,1474,1503`) | No API scopes; no re-authentication | WF-38, WF-8, ED-2 |
| Photos | `delivery_photos` in R2 (`schema.ts:1825-1839`) | No photo type; no duplicate-safe upload id | ED-5 |
| Status updates | `order_status_history`, `delivery_events`, `unit_status_history` | No transition guard; no event outbox for push or webhooks | WF-17, ED-3, CR-26 |

## 9. Cross-check: checklist items (CR Appendix A) that belong to Main

The rest belong to other sections.

| Checklist # | Topic | Plan item |
|---|---|---|
| 110-126, 129 | Pricing types, overrides, customer pricing, conditional rules | WF-27, WF-28, WF-29 |
| 127-128 | Pickup days not charged; charged period differs from reserved period | CR-6 (exists) |
| 130-134, 136 | Per-unit, before/after-tax and order discounts; exclusions | WF-33, CR-12 |
| 133 | Mark up on one order | WF-29 |
| 138-147 | Delivery fee by town, ZIP, state, distance or mile; rule order; free delivery threshold; minimum; maximum distance; restrictions | WF-30, WF-31 |
| 148-149 | Delivery methods, customer pickup | CR-25 (future) |
| 150-167 | Surface, sandbag, setup, staffing, waiver, minimum order, capacity, promotion and holiday fees | CR-14, WF-33 |
| 168-174 | Coupons | WF-33 |
| 176-189 | Taxes (default rate, by area, exempt, types per item, override, rounding, display) | WF-34, WF-37 |
| 192-193, 199-205 | Multi-category items, variations, wet/dry shared stock (exists via stock group), multi-unit, parent/child and cousin items | WF-18, CR-2 |
| 206-213 | Options, required and nested accessories, add-ons, consumables and their stock | WF-16 |
| 230-231 | Serial and bulk items | WF-15 (exists) |
| 240-249 | Packages | CR-2 |
| 251-252 | Real-time availability; prevent double booking | WF-22 (exists) |
| 253-255, 260, 276 | Conflict warnings and list, low stock, availability report | WF-23 |
| 256-258 | Buffers | CR-7 |
| 259 | Overbooking | CR-29 (decision) |
| 261-263 | Alternates, pools | CR-8 (exists), WF-18 |
| 264-267, 277, 826-829, 834 | Sub-rentals, vendor or shared inventory, multi-location | CR-23 (future) |
| 268-272 | Quantity reduction by date, downtime, maintenance, damaged/lost set-asides | WF-25, WF-20 |
| 290 | Order with live price and availability | WF-23, CR-12 |
| 295 | Recurring orders | CR-24 (future) |
| 296-297, 307-309 | Multi-day, multiple dates, shift dates, reschedule, postpone | CR-11 |
| 321-322 | Order statuses, moving back a step | WF-17 |
| 325-326 | Lock versus edit warning | WF-13, D-6 |
| 328 | Forced recalculation | WF-35, CR-12 |
| 329-330, 332 | Delete/recover, cancel without deletion, archive | CR-4 |
| 333, 836, 847 | Past orders, data import, disaster plan | CR-17 |
| 334-335 | Returns, late returns | WF-20 |
| 343 | Order activity log | WF-12 |
| 353 | Expiring quotes stop holding stock | WF-11, D-1 |
| 354, 356-366 | Schedule rules | CR-27 (future). Item 355, blackout dates, is Jewish calendar and belongs to Other |
| 594-600 | Permission groups and limited users, enforced in data and APIs | WF-38 (screens: Admin) |
| 636-641 | Online booking | CR-30 (decision; not planned) |
| 670 | Test booking mode | WF-4, CR-18 |
| 789, 792-794 | Calendar feed, public API, availability API, webhooks | CR-28 (decision), CR-26 (future) |
| 805-825 | Worker app | ED-1 to ED-6 (future) |
| 841-842 | Time zone, currency | WF-7 (exists) |

## 10. For other sections

### FOR Other: Shabbos / Yom Tov window, precise comparison

Required window: from 15 minutes before candle lighting until 10 minutes after havdalah (Dec 2 brief, Part 5 item 5; Q59). Default settings: candle lighting is shkiah −15 (`settings.ts:626`); the reopen time is Rabbeinu Tam, shkiah +72 (`settings.ts:628`); 2 extra minutes are added after it (`settings.ts:630`).

| Subsystem | Closes | Reopens | Code |
|---|---|---|---|
| **Required** | **shkiah −30** | **havdalah +10** | — |
| Staff texts and info@ emails (Q59) | shkiah −30 ✔ | hotline reopen +10 = shkiah +84 (reads "havdalah" as the hotline reopen) | `staff-pause.ts:9-27`; `tests/q59-staff-pause.test.ts` |
| Phone bookings and phone card payments | shkiah −16 (1 minute before candle lighting) | shkiah +74 | `closing-line.ts:22-27`, `settings.ts:287`, `ivr/flow.ts:1324-1327` |
| Payment links | shkiah −16, or the website window | Rabbeinu Tam +1, open 2 hours | `payments-closed.ts:73-86`, `closing-line.ts:41-46` |
| Website checkout | shkiah | shkiah +72 | `website-checkout-window.ts:3-37` |
| Admin New Booking, automatic texts, held emails, inbox auto-replies | candle lighting (shkiah −15) | shkiah +74 | `jewish-calendar.ts:395-420`, `pos/actions.ts:142-144`, `sms.ts:114-116`, `held-emails.ts:53`, `inbox.ts:544` |
| Hotline greeting | chatzos on Erev | shkiah +74 | `jewish-calendar.ts:345-358`, `settings.ts:606` |

Findings for Other:

1. Every system except Q59 staff messages closes 14 to 30 minutes later than required.
2. The reopen time is shkiah +72 to +74 everywhere except Q59 (+84).
3. There are six separate implementations and no single pause service.
4. **Dead Admin field.** "Payments and Promo Texts Stop (Minutes Before Candle Lighting)" = 15 (`CalendarSettingsForm.tsx:104-108`, `settings.ts:623`) is read by no runtime code. Payments actually stop 1 minute before candle lighting, and promo texts at candle lighting.
5. Open question for Abraham: does "havdalah" mean:
   - (a) the hotline reopen time, Rabbeinu Tam + 2 (today's Q59 reading);
   - (b) Rabbeinu Tam itself; or
   - (c) tzeis 8.5° (earlier than Rabbeinu Tam, which goes against the Nov 28 "till Rabbeinu Tam" rule)?

### FOR the other sections

- **FOR Other (more):** backups and a tested restore (WF p10 test 13). Durable jobs with a dead-letter list (WF p3 rule 8). Audit log is not append-only: rows are deleted as claim tokens (`invoices.ts:373`, `email-auto-replies.ts:96`); there are 133 separate writers. MFA with an authenticator app (WF p9). Campaigns can send outside production (`campaigns.ts:19`). Integration status and pause (CR p5).
- **FOR Admin:** screens for availability blocks, the availability breakdown, the edit-conflict notice, quotes, leads, organizations and venues, and the role matrix. The feature registry fields (dependencies, approval date, cost, rollback: WF p9 §12, CR p16). Hide or wire the dead Shabbos field above.
- **FOR Payments:** the deposit step is not connected (`deposit-rules.ts:9`) and the CR-12 pipeline needs it. `book_entries(order_id, ref)` has no unique index; duplicates are stopped only in code (`orders.ts:724-727`). CR tests 5 and 11.
- **FOR Books:** `audit_log` deletes in `bookkeeping/actions.ts:194,235`. Tax by category and jurisdiction once WF-34 and CR-13 exist.
- **FOR Phone Line:** call recording stays OFF (`settings.ts:819`, `switch-guard.ts:15`). Phone screen drafts and versions exist (`screen-drafts.ts`, `prompt-versions.ts`). Caller wording for any new hold or cut-off times.
- **FOR Website:** the inquiry form should call `createLead()` (WF-10) when it exists. Never show availability as guaranteed.
