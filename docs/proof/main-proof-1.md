# Main Proof, Part 1 of 4 (Rows WF-04 to CR-B37)

Abraham's order of Dec 3, 2026: nothing from the four documents may be missed. Checked on branch `claude/main-proof-1`,
started from `e31f7731`. One line for each of the 68 rows. Hark's first-pass status was not used as proof: every line
names a real file and a real test, and the commit is `git log -1 --format=%h -- <test file>`.

Status words: BUILT (works today), BUILT-OFF-SWITCH (built, behind the named Owner switch, Off), PLANNED (in a plan, an
owner decision; not code), FUTURE PHASE (Customer App or Driver App, or marked future in the documents), CONFLICT-SWITCH
(today's decided or live behavior is the default; the document's version is behind the switch, Off; both tested),
MISSING (not proven).

> **Consolidated Dec 3, 2026 (`claude/main-proof-all`, see `docs/proof/main-proof-summary.md`).** Rows marked "(consolidated)" now point at the one implementation kept when two proof branches built the same feature; the commit column names the consolidation commit.

| ID | Status | File path | Test name | Commit |
|---|---|---|---|---|
| WF-04 | BUILT | `src/lib/db/schema.ts`, `src/lib/db/index.ts`, `src/lib/services/index.ts` | `tests/main-proof-1.test.ts` > "WF-04: one database holds customer, lead, quote, order, inventory, pricing, payment, delivery, document, comms and reporting data" | 8b2b547c |
| WF-10 | FUTURE PHASE | `docs/future-apps-backend.md`; backend piece built: `src/app/api/v1/staff/` (switch `apiV1On`, Off) | `tests/api-v1-staff.test.ts` > "apiV1On is Off by default and every route file is covered here", "a delivery key gets no money fields..." | c1890a40 |
| WF-18 | BUILT | `package.json`, `tsconfig.json` | `tests/main-proof-1.test.ts` > "WF-18: Next.js 15 with TypeScript (strict)" | 8b2b547c |
| WF-19 | CONFLICT-SWITCH | env `PREVIEW_WRITE_GUARD` (`src/lib/orders.ts` `previewRefused`), switches `previewNoMoney` (`src/lib/preview-money.ts`), `previewNoRealSends` (`src/lib/sms.ts`), all Off | `tests/wf4-preview-write-guard.test.ts` > "variable unset on a preview: today's behavior", "\"on\" + preview: texts, emails and order saves are refused"; `tests/wf-preview-never-moves-money.test.ts` | f0cb57f6 |
| WF-20 | BUILT | `src/lib/db/index.ts`, `docs/handover/services-and-costs.md` | `tests/main-proof-1.test.ts` > "WF-20: the production database is Neon PostgreSQL through the Postgres driver" | 8b2b547c |
| WF-21 | PLANNED | `drizzle/`, `drizzle.config.ts` (Drizzle kept; question Q-1) | `tests/main-proof-1.test.ts` > "WF-21 (today, Q-1): Drizzle is the one schema and migration tool; Prisma is not installed" | 8b2b547c |
| WF-27 | BUILT | `src/lib/services/pricing.ts`, `src/lib/price-pipeline.ts` (one pipeline; `pricingOrderSpec71` Off keeps today's order) | `tests/wf1-services-layer.test.ts` > "services/pricing: every export is the original function"; `tests/cr12-pricing-pipeline.test.ts` > "Switch OFF: today's totals to the cent" | 533dd14e |
| WF-28 | BUILT | `src/lib/services/*.ts` (12 services), `src/app/api/v1/staff/` | `tests/wf1-services-layer.test.ts` > "the staff API (/api/v1/staff) takes its domain code only from src/lib/services" | 533dd14e |
| WF-29 | BUILT | `src/lib/order-pricing.ts` `quoteBooking`, `src/lib/orders.ts` `reserveInTx`, `src/app/admin/(app)/pos/actions.ts` | `tests/main-proof-1.test.ts` > "WF-29: the price is worked out on the server from the catalog; a price sent with a booking is ignored" | 8b2b547c |
| WF-30 | CONFLICT-SWITCH | env `PREVIEW_WRITE_GUARD`; switches `previewNoMoney`, `previewNoRealSends` (Off) | `tests/wf4-preview-write-guard.test.ts`; `tests/wf-preview-never-moves-money.test.ts` > "Off: the preview site works like today", "On, preview: no Sola card page..."; `tests/o15-preview-guard.test.ts` | f0cb57f6 |
| WF-31 | BUILT | `src/lib/api-keys.ts` (encrypted key store), environment variables only (`docs/handover/environment-variables.md`) | `tests/api-keys.test.ts` > "encrypts values; only the last 4 are kept to show"; `tests/env-keys-fallbacks.test.ts` | a7b53747 |
| WF-33 | BUILT | `src/lib/db/schema.ts` (timestamptz), `src/lib/dates.ts` | `tests/main-proof-1.test.ts` > "WF-33: every stored time is a timestamp with time zone (UTC)..."; `tests/b28-one-time-zone.test.ts` | 8b2b547c |
| WF-35 | BUILT-OFF-SWITCH | `apiV1On`; `src/app/api/v1/staff/`, `docs/api-v1-openapi.yaml` | `tests/api-v1-staff.test.ts` > "OFF: every route answers 404...", "the key page and its buttons are the Owner's alone, and the OpenAPI file lists every route" | c1890a40 |
| WF-57 | CONFLICT-SWITCH | `deliveryTwoZoneOnly`; `src/lib/delivery-flat.ts` | `tests/delivery-flat.test.ts` > "WF-31: two-zone switch Off = today; On = one $10 Kiryas Joel / $15 Nearby Towns fee..." | cc1cb95d |
| WF-88 | BUILT-OFF-SWITCH | `customerContactsOn`, `savedVenuesOn`; `src/lib/customer-contacts.ts`, `src/lib/saved-venues.ts` | `tests/wf-customer-contacts.test.ts` > "adds, refuses repeats and the main contact, removes with a record, logs everything"; `tests/plan-verify-cr3.test.ts` | d5d3275b |
| WF-100 | BUILT-OFF-SWITCH | `stockViewOn`, `posAlternativesOn`; `src/lib/stock-view.ts`, `src/lib/alternatives.ts` | `tests/wf-stock-view.test.ts` > "shows booked, held, blocked and free..."; `tests/wf-pos-alternatives.test.ts` > "On: a smaller size free that day..." | 96f8f489 |
| WF-101 | BUILT-OFF-SWITCH | `priceTraceOn`; `src/lib/total-breakdown.ts`, `src/lib/price-trace.ts` | `tests/cr13-total-breakdown.test.ts` > "subtotal, fees, discounts, taxable subtotal, tax, deposit, paid and balance add up to the cent" | b0a8548b |
| WF-104 | BUILT-OFF-SWITCH | `orderFieldHistoryOn`; `src/lib/order-field-history.ts` | `tests/wf12-order-field-history.test.ts` > "On: changing the address shows the old and new address, who and when" | 08374252 |
| WF-105 | BUILT-OFF-SWITCH (consolidated) | `orderEditConflictCheckOn`, `editPresenceOn`, and the lock `editLockOn` (Main proof 4, A325; this branch's `orderEditLockOn` was the same feature and was removed); `src/lib/edit-order.ts` | `tests/wf-order-edit-conflict.test.ts` > "On: the second save is refused with who and when"; `tests/main-proof-1-builds.test.ts` > "Off by default; On: the first to open holds it, the second is refused until the first saves or 15 minutes pass"; `tests/main-proof-4-edit-lock.test.ts` | 1b211260 |
| WF-106 | BUILT | `src/lib/order-number.ts` (serial id; orders never reused) | `tests/item45-order-number.test.ts` > "can be moved up, never down"; `tests/main-proof-1.test.ts` > "CR-B34: unique order number..." | 488bea0a |
| WF-107 | BUILT | `src/lib/units.ts`, `equipment_units` | `tests/units.test.ts` > "the database refuses the same unit twice on the same day" | f2b53fdc |
| WF-108 | BUILT-OFF-SWITCH | `accessoryStockCheck`; `src/lib/accessory-stock.ts` | `tests/wf16-accessory-stock.test.ts` > "On: 2 blowers, 3 houses: two bookings fit..., the third is refused" | 885bd312 |
| WF-109 | BUILT-OFF-SWITCH | `orderStatusRulesOn`, new `extraUnitStatusesOn`; `src/lib/order-status-rules.ts`, `src/lib/stock-statuses.ts` | `tests/main-proof-1-builds.test.ts` > "every one of the eleven words is reached", "a Retired or Cleaning unit is out of stock"; `tests/wf17-status-rules.test.ts` | 01cfed43 |
| WF-110 | BUILT-OFF-SWITCH | `stockBlocksOn`, `rentalBuffersOn`, `accessoryStockCheck`, `packagesOn`; `src/lib/availability.ts` | `tests/stock-layers-together.test.ts` > "all on: boats = 3 booked + 1 blocked + 2 spare; blowers = 2 for the houses + 1 spare; nothing twice" | 52e5c246 |
| WF-111 | CONFLICT-SWITCH | `blockPickupDay`; `src/lib/availability.ts` | `tests/wf19-block-pickup-day.test.ts` > "acceptance: On, a Sunday booking of the only unit refuses Monday; Off, Monday is allowed (today)" | 0fb1b906 |
| WF-112 | CONFLICT-SWITCH | `uniformTenMinutePaymentHold`; `src/lib/uniform-payment-hold.ts`, `src/lib/late-payment.ts` | `tests/cr15-wf21-hold-minutes.test.ts` > "On: every payment-step hold is 10...", "Off: exactly today"; `tests/late-payment.test.ts` > "after the hold ended, items taken: Needs staff attention, never confirmed" | 443fbc72 |
| WF-113 | BUILT | `src/lib/stock-lock.ts`, `src/lib/orders.ts` | `tests/race-pos-phone.int.test.ts` > "Admin New Booking and phone callers race for the last unit: exactly one wins"; `tests/plan-verify-wf22.test.ts` | b432043e |
| WF-114 | BUILT-OFF-SWITCH | `stockViewOn`; `src/lib/stock-view.ts` | `tests/wf-stock-view.test.ts` > "shows booked, held, blocked and free; free matches what the booking check allows" | 96f8f489 |
| WF-115 | BUILT | `src/lib/availability.ts` | `tests/availability.test.ts` > "never negative" | f2b53fdc |
| WF-116 | BUILT-OFF-SWITCH | `stockBlocksOn`; `src/lib/stock-blocks.ts` | `tests/wf-stock-blocks.test.ts` > "ending a block gives the units back; the row stays, and both steps are in the Activity log", "checks the form and is Owner only" | eb22f2c2 |
| WF-117 | CONFLICT-SWITCH | `inspectOnReturnOn`; `src/lib/unit-care.ts` | `tests/wf-inspect-on-return.test.ts` > "Off: a picked-up unit is given to the next booking, as today", "On: after a new pickup the unit waits" | 50404ebd |
| WF-119 | BUILT-OFF-SWITCH (consolidated) | `packingListOn`, and `packingListPartsOn` (Main proof 3: each item's accessories and a package's contents; this branch's `packingListAccessoriesOn` was the same feature and was removed); `src/lib/packing-list.ts` `withHiddenParts` | `tests/main-proof-1-builds.test.ts` > "Off: today's list; On with needs: each house adds its blower"; `tests/main-proof-all-consolidation.test.ts` > "all On together"; `tests/wf16-accessory-stock.test.ts` | 010159d8 |
| WF-120 | BUILT-OFF-SWITCH | `priceRuleVersionsOn`; `src/lib/price-rules.ts` | `tests/wf27-price-rule-versions.test.ts` > "WF-27 an order says..." | b0a8548b |
| WF-121 | BUILT-OFF-SWITCH (consolidated) | `durationPricingOn` (weekday runs, kept); customer-type prices are `rateRulesOn` rate rules ("Item: type School = 90%", Main proof 3; this branch's "Type School:" lines in the customer price list were removed); hourly, overnight, time of day, weekly and monthly are also rate rules; `src/lib/rule-types/line-prices.ts` (the one price step), `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-1-builds.test.ts` > "weekend and weekday prices as a run of weekdays", "customer-type prices; a customer's own price wins over the type's"; `tests/main-proof-3-prices.test.ts`; `tests/main-proof-all-consolidation.test.ts` > "one price step" | 010159d8 |
| WF-122 | BUILT-OFF-SWITCH | `customerPriceListsOn`, `handPriceOn`; `src/lib/rule-types/line-prices.ts`, `src/lib/hand-price.ts` | `tests/rule-types-customer-price-lists.test.ts`; `tests/new-plan-58-hand-price.test.ts` > "sets the rentals amount...; logged with the reason" | 25976f55 |
| WF-123 | BUILT-OFF-SWITCH | `deliveryRulesOn`; `src/lib/delivery-rules.ts`, `src/lib/delivery-flat.ts` (one combined fee); straight-line miles from the warehouse (free, no map service) are Main proof 3's `deliveryMilesOn` (`src/lib/delivery-miles.ts`) | `tests/wf30-delivery-rules.test.ts` > "a ZIP rule prices that ZIP exactly as set, without any map service"; `tests/main-proof-3-fees.test.ts`. Driving distance by road: locked placeholder `deliveryDistanceBandsOn` (a cost) | ec9e6716 |
| WF-124 | CONFLICT-SWITCH | `deliveryTwoZoneOnly`; `src/lib/delivery-flat.ts` | `tests/delivery-flat.test.ts` > "WF-31: two-zone switch Off = today; On = one $10 / $15 fee" | cc1cb95d |
| WF-125 | BUILT | `src/lib/setup-addon.ts` | `tests/setup-addon.test.ts` > "empty Services list, other services, a $0 or switched-off Setup: hidden" | 0a7d3229 |
| WF-126 | BUILT-OFF-SWITCH | `couponsOn`, `minOrderOn`, `freeDeliveryOverOn`, `autoFeesOn`, `damageWaiverOn`; `src/lib/rule-types/` | `tests/rule-types-all-off.test.ts` > "every switch starts Off", "phone, website, New Booking and POS-shaped orders"; `tests/rule-types-*.test.ts`; `tests/wf-order-thresholds.test.ts` | 25976f55 |
| WF-127 | BUILT-OFF-SWITCH | `taxCategoriesOn`, `taxExemptRulesOn`; `src/lib/tax-categories.ts`, `src/lib/tax-exempt.ts`, `src/lib/fees-tax.ts` (county), `src/lib/pricing.ts` (rounding) | `tests/wf34-tax-categories.test.ts` > "On: a non-taxable item on a taxed order adds no tax"; `tests/wf-tax-exempt-rules.test.ts`; `tests/books-deep-b09-tax-by-county.test.ts`. Accountant review: not code (Books N10) | ec9e6716 |
| WF-128 | BUILT-OFF-SWITCH | `lockLinePricesWhenConfirmed`; `src/lib/orders.ts` `pricesFrozen` | `tests/wf35-lock-prices-when-confirmed.test.ts` > "On: a confirmed and paid order keeps its lines and subtotal; a new booking gets the new price" | d8ef7c3d |
| WF-129 | BUILT-OFF-SWITCH | `priceTraceOn`; `src/lib/price-trace.ts` | `tests/wf36-price-trace.test.ts` > "2 items, delivery and tax: the steps add up to the stored total, each with its rule" | 2d87858d |
| WF-130 | BUILT-OFF-SWITCH | `handPriceOn`, `taxOverrideOn`; `src/lib/hand-price.ts`, `src/lib/tax-override.ts` | `tests/wf37-tax-override.test.ts` > "someone without permission... is refused", "a reason is required"; `tests/new-plan-58-hand-price.test.ts` | fec7534b |
| WF-188 | BUILT | role checks in every Admin action and route (`src/lib/auth.ts` helpers, `src/lib/staff-perms.ts`) | `tests/o13-every-action-refuses-signed-out.test.ts` > "each one refuses and writes nothing", "a signed-in Delivery driver calling every action directly changes no money..."; `tests/wf38-delivery-redaction.test.ts` | ea6f75a3 |
| WF-205 | CONFLICT-SWITCH | `blockPickupDay`; `src/lib/availability.ts` | `tests/wf19-block-pickup-day.test.ts` > "acceptance: On..., Off, Monday is allowed (today)" | 0fb1b906 |
| WF-206 | BUILT | `src/lib/stock-lock.ts` | `tests/race-pos-phone.int.test.ts` > "twenty callers at once for two units: exactly two win" (CI job "Race tests") | b432043e |
| WF-207 | CONFLICT-SWITCH | `uniformTenMinutePaymentHold`; `src/lib/orders.ts` `releaseExpired`, `src/lib/late-payment.ts` | `tests/reserve.int.test.ts` > "expired holds stop counting and are released by the sweep"; `tests/cr15-wf21-hold-minutes.test.ts` (both sides); `tests/late-payment.test.ts` | 443fbc72 |
| WF-208 | BUILT | `src/lib/order-pricing.ts`, `src/lib/orders.ts` | `tests/wf-price-snapshot.test.ts` > "a catalog price change, a new sales tax rate and a re-check of the order leave a paid order exactly as it was"; `tests/wf35-lock-prices-when-confirmed.test.ts` | 9d55c01f |
| WF-209 | BUILT | `src/lib/auth.ts` role helpers, Admin layout sign-in | `tests/wf-driver-no-money.test.ts` > "a Delivery login is refused every money download", "a visitor who is not signed in (a customer) is refused every Admin download"; `tests/wf38-delivery-redaction.test.ts` | 426fc0fb |
| WF-214 | CONFLICT-SWITCH | `previewNoMoney`, `previewNoRealSends`, env `PREVIEW_WRITE_GUARD` (all Off) | `tests/wf-preview-never-moves-money.test.ts` > "On, preview: no Sola card page, no card payment by phone"; `tests/o15-preview-guard.test.ts` > "on a preview with keys and the switch on: the text and the email are logged, not sent" | 7ddde983 |
| WF-215 | BUILT | `src/lib/feature-register.ts`, `docs/feature-register.md`, `docs/feature-register-map.json` | `tests/wf215-feature-register.test.ts` > "the parsed checklist has A1 to A849 exactly once each", "the map has every id exactly once and no unknown id" | 1571928e |
| WF-216 | BUILT | `docs/milestones.md` (owner acceptance column: Abraham only) | `tests/main-proof-1-builds.test.ts` > "all nine, in order, each with its files (which exist) and an acceptance column nobody has filled for Abraham" | 01cfed43 |
| WF-217 | BUILT | `docs/erd.md`, `docs/data-dictionary.md`, `docs/api-surface.md`, generated `docs/handover/database-dictionary.md`, `database-diagram.md`, `environment-variables.md`, `migration-history.md`; `docs/handover/incident-plan.md`, `deploy-order.md` | `tests/o61-handover-docs.test.ts` > "are up to date with the database, the settings keys and the screens"; `tests/wf6-empty-database-migrations.test.ts` | 0012e310 |
| WF-224 | BUILT | `docs/exclusions-and-deferred.md` (generated), `src/lib/feature-register.ts` `exclusionsMarkdown`, `docs/handover/services-and-costs.md` | `tests/main-proof-1-builds.test.ts` > "docs/exclusions-and-deferred.md is written from the register and is up to date" | 01cfed43 |
| CR-B03 | CONFLICT-SWITCH | `blockPickupDay` (Owner's setting; not handed to anyone unless the Owner does); `src/lib/availability.ts` `pickupDateFor` (business dates) | `tests/wf19-block-pickup-day.test.ts` > "is Off by default and listed in All Settings in Title Case", "the dates: a Sunday booking is picked up Monday, a Friday booking Sunday" | 0fb1b906 |
| CR-B05 | BUILT | `src/lib/online-booking.ts` (`onlineBookingMode` off by default; Owner-only preview proves the engine; `sitePhase1Lock`). Cart, checkout and customer login: Rejected under Part 0 | `tests/website-w07-online-booking.test.ts` > "off by default; only off and preview can be chosen", "quotes the same as New Booking, cuts quantities to what is free, and saves nothing" | 4016bce7 |
| CR-B17 | BUILT | `src/lib/services/` (inventory, pricing, orders, payments, documents, notifications, routing, customers, reports, audit, availability, deliveries) | `tests/wf1-services-layer.test.ts` > "CR-B17: the ten modules of the Complete Rental document each have a service" | 533dd14e |
| CR-B20 | FUTURE PHASE | `docs/spec-plan-main.md` CR-21 (FUT); today one business time zone `src/lib/dates.ts` | `tests/b28-one-time-zone.test.ts` > "dates and the Jewish calendar use the same zone" | 9ada0839 |
| CR-B24 | BUILT | `docs/erd.md`, `docs/data-dictionary.md`, generated `docs/handover/database-dictionary.md` | `tests/o61-handover-docs.test.ts` > "are up to date with the database..." | 0012e310 |
| CR-B25 | BUILT-OFF-SWITCH | `customerContactsOn` (phones, emails, saved addresses, type), new `customerProfileExtrasOn` + `referralSourceList` (tags, referral source, blocked, billing address); `src/lib/record-profiles.ts`, migration 0191 | `tests/main-proof-1-builds.test.ts` > "CR-B25 On: tags, referral source, blocked with a reason, billing address; logged"; `tests/wf-customer-contacts.test.ts` | 01cfed43 |
| CR-B26 | BUILT-OFF-SWITCH | `customerContactsOn` (contacts), new `orgBillingDetailsOn` (purchase order details, consolidated billing); `src/lib/record-profiles.ts` | `tests/main-proof-1-builds.test.ts` > "CR-B26 On: purchase order details and consolidated billing (one level, never itself)" | 01cfed43 |
| CR-B27 | BUILT-OFF-SWITCH | `savedVenuesOn` (reusable venue), new `venueDetailsOn` (access, map pin, permit, surface, power); `src/lib/record-profiles.ts` | `tests/main-proof-1-builds.test.ts` > "CR-B27 On: a saved venue's access, map pin, permit, surface and power; only the customer's own venue"; `tests/plan-verify-cr3.test.ts` | 01cfed43 |
| CR-B29 | BUILT | `equipment_units` (code, serial, location, status, purchase cost), `unit_status_history`, `src/lib/units.ts` | `tests/main-proof-1.test.ts` > "CR-B29: a serialized unit has its serial and asset code, home location, status, purchase cost and maintenance history"; `tests/units.test.ts` | 8b2b547c |
| CR-B31 | BUILT-OFF-SWITCH | price on the line (always), `priceRuleVersionsOn` (source rule), new `lineTaxSnapshotOn` (tax category, rate, taxable amount, overrides); `src/lib/line-tax-snapshot.ts` | `tests/main-proof-1-builds.test.ts` > "Off: nothing kept; On: every line, with a non-taxable category left out of the taxable amount"; `tests/wf27-price-rule-versions.test.ts` | 01cfed43 |
| CR-B34 | BUILT | `orders.id`, `book_invoices.number` unique, `book_entries_auto_payment_once`, `equipment_units_code_idx` | `tests/main-proof-1.test.ts` > "CR-B34: unique order number, invoice number, payment reference and asset code"; `tests/o17-o18-indexes.test.ts` | 8b2b547c |
| CR-B35 | BUILT-OFF-SWITCH | `ordersNoDeleteOn` (migration 0136), `orderArchiveOn`; `src/lib/order-archive.ts`; RESTRICT plan `docs/cr4-restrict-plan.md` | `tests/cr4-order-archive.test.ts` > "trying to delete an order with history is refused (ordersNoDeleteOn on); everything stays"; `tests/books-plan-no-financial-deletes.test.ts` | 5582b2bf |
| CR-B36 | BUILT-OFF-SWITCH (consolidated) | `orderEditConflictCheckOn` (version check by last change time), and the lock `editLockOn` (kept from Main proof 4); `src/lib/edit-order.ts` | `tests/wf-order-edit-conflict.test.ts` > "On: the second save is refused with who and when, and nothing is changed"; `tests/main-proof-1-builds.test.ts` (lock), `tests/main-proof-4-edit-lock.test.ts` | 1b211260 |
| CR-B37 | BUILT-OFF-SWITCH | `orderArchiveOn` (archive), `privacyEraseOn` (Owner, typed confirmation); `src/lib/order-archive.ts`, `src/app/admin/(app)/customers/[id]/privacy-actions.ts` | `tests/cr4-order-archive.test.ts` > "On: archiving hides the order from All Orders and keeps everything"; `tests/deep-check-a33-customer-privacy.test.ts` | 5582b2bf |

## What Was Missing and What Was Built

| Row | What was missing | Built (switch, Off) |
|---|---|---|
| CR-B17 | Documents, notifications, routing, reports, audit and inventory modules | `src/lib/services/{inventory,documents,notifications,routing,reports,audit}.ts` (re-exports only; no switch needed, no behavior) |
| WF-105, CR-B36 | D-6: the lock the checklist asks for, beside the documents' warning | `editLockOn` (consolidated: Main proof 4's, with the Locked notice) |
| WF-109 | Stock statuses Cleaning, Retired (and the document's eleven words) | `extraUnitStatusesOn`; `stockStatus()` |
| WF-119 | Required accessories on the pick and pack list | `packingListPartsOn` (consolidated: Main proof 3's, also package contents) |
| WF-121 | Weekend and weekday prices; customer-type prices | weekday runs inside `durationPricingOn`; customer type as a `rateRulesOn` rate rule (consolidated) |
| CR-B25 | Customer tags, referral source, blocked status, billing address | `customerProfileExtrasOn`, list `referralSourceList` |
| CR-B26 | Purchase order details, consolidated billing | `orgBillingDetailsOn` |
| CR-B27 | Venue access instructions, map pin, permit, surface and power | `venueDetailsOn` |
| CR-B31 | Line tax category, rate, taxable amount and overrides | `lineTaxSnapshotOn` |
| WF-224 | One written exclusions and deferred list | `docs/exclusions-and-deferred.md` (generated) |
| WF-216 | Milestones 0 to 8 with owner acceptance | `docs/milestones.md` |
| WF-04, WF-18, WF-20, WF-21, WF-29, WF-33, CR-B29, CR-B34 | Code existed; no test proved the row | `tests/main-proof-1.test.ts` |

Migration: `drizzle/0191_record_profiles.sql` (additive, one empty table; journal "when" 1796271491460).

## Totals

| | Rows |
|---|---|
| Checked | 68 |
| BUILT | 26 |
| BUILT-OFF-SWITCH | 28 |
| PLANNED | 1 (WF-21) |
| FUTURE PHASE | 2 (WF-10, CR-B20) |
| CONFLICT-SWITCH | 11 |
| Still MISSING | 0 rows; 1 part waits for a cost (WF-123 driving distance by road; straight-line miles are built in Main proof 3). WF-121 hourly, overnight, time-of-day, weekly and monthly were built in Main proof 3 (`rateRulesOn`) |

- New tests: 2 files (`tests/main-proof-1.test.ts`, 8 tests; `tests/main-proof-1-builds.test.ts`, 18 tests) plus 1 new test in `tests/wf1-services-layer.test.ts`.
- New switches (all Off; `orderEditLockOn` and `packingListAccessoriesOn` were removed in the consolidation as duplicates of `editLockOn` and `packingListPartsOn`): `extraUnitStatusesOn`, `customerProfileExtrasOn` (with the list `referralSourceList`), `orgBillingDetailsOn`, `venueDetailsOn`, `lineTaxSnapshotOn`.
- Costs (listed, nothing bought or turned on): Neon free second project for a preview database, $0 (WF-19, WF-30); distance and per-mile delivery prices need a map service such as Google Maps (a free monthly allowance, then about $5 per 1,000 requests; WF-123, still locked); Vercel Pro about $20 a month and a Neon paid plan only if the free limits are reached (CR-31, CR-32, not planned).
- Drafts: none. Every new word is staff-only Admin wording; no customer-facing words, phone prompts, texts or emails were added.
- Rejected under Part 0 (noted, not built): customer logins, cart, checkout and online self-service booking (CR-B05).

## Questions for Abraham

1. **Q-P1-1 (D-6):** when two staff edit one order, warn (the documents; `orderEditConflictCheckOn`, `editPresenceOn`) or lock (the checklist; `editLockOn`, the one lock kept after the consolidation)? Both are built and Off. (Same question as Q4-2.)
2. **Q-P1-2 (WF-121), now built in Main proof 3 (`rateRulesOn`, Off):** hourly, overnight, time-of-day, weekly and monthly prices. Rentals are by the day and a booking over several days is one order per day, so there is no rental hour or single multi-day line to price. Are these wanted? If yes: weekly and monthly by the number of days in a payment group?
3. **Q-P1-3 (CR-B25):** should a Blocked customer be refused on the phone, the website and New Booking, or stay a note for staff (built: a note)?
4. **Q-P1-4 (CR-B03):** should Pickup Day Counts as Booked stay the Owner's alone forever (never handed to another role on My Settings)? Today it is the Owner's unless he hands it over.
5. **Q-1 (WF-21):** keep Drizzle (recommended) or move to Prisma? Nothing changes until he decides.
6. **WF-123:** distance and per-mile delivery prices need a paid map service after a free allowance: yes or no?
