# Main Proof, Part 3 of 4 (Rows ED-31 to A252)

Checked Dec 3, 2026 on branch `claude/main-proof-3`, started from `e31f7731`. One line per row of the coverage register's part 2 (95 rows). The first-pass status was not taken as proof: each row was checked against the code and a test that proves it. Rows that had no file and test were built (behind an Admin switch, Off) or given a test.

Format: ID | status | file path | test (file: name) | commit. BUILT-OFF-SWITCH names its switch; the commit is `git log -1 --format=%h` of the test file (of the document for FUTURE PHASE).

> **Consolidated Dec 3, 2026 (`claude/main-proof-all`, see `docs/proof/main-proof-summary.md`).** Rows marked "(consolidated)" now point at the one implementation kept when two proof branches built the same feature; the commit column names the consolidation commit.

| ID | Status | File | Test | Commit | Note |
|---|---|---|---|---|---|
| ED-31 | FUTURE PHASE | `docs/future-apps-backend.md` | `tests/api-v1-staff.test.ts`: wrong scope: 403 (a scope not on the key, and office-only scopes on a delivery key); tests/wf38-delivery-redaction.test.ts: the driver's own stop buttons answer with a message only, never the order; tests/wf-inspect-on-return.test.ts: On: after a new pickup the unit waits; marking it Inspected (name and time kept) frees it | c1890a40 | Driver app acceptance tests. Backend pieces checked: assigned jobs only, no finance, revoke (a revoked key: 401), pickup not available before inspection, audit rows: built and tested. Barcode scans belong to A278-A289 (Admin's rows); offline sync keys, photo upload ids, GPS and push are app pieces, listed in docs/future-apps-backend.md gaps 4-7. |
| ED-32 | FUTURE PHASE | `docs/future-apps-backend.md` | Decisions for you (app type, fields, sign-in hours, retention, wording) | e550b6b8 | Owner approval gates; no code. |
| A43 | BUILT-OFF-SWITCH (`textSecondNumberOn`) | `src/lib/sms.ts` | `tests/main-proof-3-stock.test.ts`: A43: texts to a customer's other phones (textSecondNumberOn) | 2541763e | Transactional texts only; each copy passes its own number's consent and STOP checks. Needs customerContactsOn too. Built or tested today. |
| A108 | BUILT-OFF-SWITCH (`waiverRefundByDiscountOn`) | `src/lib/rule-types/damage-waiver.ts` | `tests/main-proof-3-fees.test.ts`: A108 the waiver given back as a discount line: Off refused; On a discount of the same amount, nothing refunded | 5543a914 | Server function; no order-page button yet (FOR Admin). Built or tested today. |
| A110 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A110 hourly rate and A116 minimum hours then extra hours or half-hours | 0b42d8cc | Needs Rental Starts / Rental Ends (new staff event-detail fields). Built or tested today. |
| A111 | BUILT | `src/lib/order-pricing.ts` | `tests/decision-47-two-full-days.test.ts`: a balloon and 200 ocean balls: both charged two full days ($10 ocean balls -> $20) | f2b53fdc | Catalog price is the day price. |
| A112 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A112 weekly and monthly rates, A115 fixed price, A117 overnight | 0b42d8cc |  Built or tested today. |
| A113 | BUILT | `src/lib/offers.ts` | `tests/decision-47-two-full-days.test.ts`: a one-and-a-half-day booking is unchanged: 200 ocean balls on a regular Friday to Sunday add $15 | f2b53fdc | Second day at 50% off (Nov 29 rule). |
| A114 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A114 templates for many items, A193 a category's price (with A192 extra categories); the item's own line wins | 0b42d8cc |  Built or tested today. |
| A115 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A112 weekly and monthly rates, A115 fixed price, A117 overnight | 0b42d8cc |  Built or tested today. |
| A116 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A110 hourly rate and A116 minimum hours then extra hours or half-hours | 0b42d8cc |  Built or tested today. |
| A117 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A112 weekly and monthly rates, A115 fixed price, A117 overnight | 0b42d8cc | Overnight read as: pickup day after the event day (question Q3). Built or tested today. |
| A118 | BUILT-OFF-SWITCH (`durationPricingOn`) | `src/lib/rule-types/line-prices.ts` | `tests/rule-types-duration-pricing.test.ts`: Off (default, rules typed in): today's price; On: only the Sunday booking changes; priced again it never stacks; Off again: back | ee6da65b | Weekday rules (Friday = 110%, Sunday = 110%). |
| A119 | BUILT-OFF-SWITCH (`durationPricingOn`) | `src/lib/rule-types/line-prices.ts` | `tests/rule-types-duration-pricing.test.ts`: Off (default, rules typed in): today's price; On: only the Sunday booking changes; priced again it never stacks; Off again: back | ee6da65b | Monday = 90% style lines. |
| A120 | BUILT-OFF-SWITCH (`durationPricingOn`) | `src/lib/rule-types/line-prices.ts` | `tests/rule-types-duration-pricing.test.ts`: reads weekdays, holiday weeks, date ranges and item lines; problems name the line | ee6da65b | Date ranges, Chanukah and Chol Hamoed weeks. |
| A121 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A121 time of day, A122 area, A124 customer type | 0b42d8cc |  Built or tested today. |
| A122 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A121 time of day, A122 area, A124 customer type | 0b42d8cc |  Built or tested today. |
| A123 | BUILT-OFF-SWITCH (`customerPriceListsOn`) | `src/lib/rule-types/line-prices.ts` | `tests/rule-types-customer-price-lists.test.ts`: Off (default): Catalog price for everyone; On: only that customer and item | 25976f55 |  |
| A124 | BUILT-OFF-SWITCH (`rateRulesOn`, consolidated) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A121 time of day, A122 area, A124 customer type; `tests/main-proof-1-builds.test.ts` "customer-type prices" | 010159d8 | Customer types from customerTypes (WF-4.2-4). The one way to price by customer type: Main proof 1's "Type School:" lines in the customer price list (WF-121) were folded into this rule. |
| A126 | BUILT | `src/lib/custom-offers.ts` | `tests/item49-offers-list.test.ts`: dates, minimum order, every Nth item, items by type or category | d99da8f3 | Each offer has its own on/off; none set = today. |
| A127 | BUILT | `src/lib/availability.ts` | `tests/rental-days.test.ts`: a Friday booking holds the unit Friday and Shabbes; Sunday (its pickup day) is free again (Abraham, Nov 24, 2026) | f2b53fdc | Pickup day and Shabbos are not charged. |
| A128 | BUILT | `src/lib/availability.ts` | `tests/rental-days.test.ts`: a booking needs the unit free on every day from delivery up to (not including) its pickup day | f2b53fdc |  |
| A129 | BUILT-OFF-SWITCH (`handPriceOn`) | `src/lib/hand-price.ts` | `tests/new-plan-58-hand-price.test.ts`: sets the rentals amount; delivery and sales tax are added as usual; logged with the reason | 09fb7fc8 | Order rentals amount by hand (not per line: question Q4). |
| A131 | BUILT-OFF-SWITCH (`discountAfterTaxOn`) | `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts`: Off (today): the discount line is taxed (it lowers the taxed amount); On: not taxed (after tax) | 0b42d8cc |  Built or tested today. |
| A133 | BUILT-OFF-SWITCH (`handPriceOn`) | `src/lib/hand-price.ts` | `tests/new-plan-58-hand-price.test.ts`: the pay page adds up to the new total, lower or higher than the items (Dec 2 audit) | 09fb7fc8 | A higher hand price marks the order up. |
| A134 | BUILT | `src/lib/order-pricing.ts` | `tests/cr12-pricing-pipeline.test.ts`: today's order on the same order (for comparison): the 10% does not count the delivery and the tax is added in two parts | 075b97af |  |
| A135 | BUILT-OFF-SWITCH (`priceFormulaOn`) | `src/lib/price-formula.ts` | `tests/main-proof-3-prices.test.ts`: works out sums to the cent; never code; Off = the typed text unchanged | 0b42d8cc | In the Owner's Price by Hand box. Built or tested today. |
| A138 | BUILT | `src/lib/pricing.ts` | `tests/pricing.test.ts`: surrounding Orange County towns are the $15 zone | f2b53fdc | Zone map today; town rules behind deliveryRulesOn (tests/wf30-delivery-rules.test.ts). |
| A139 | BUILT-OFF-SWITCH (`deliveryRulesOn`) | `src/lib/delivery-rules.ts` | `tests/wf30-delivery-rules.test.ts`: a ZIP rule prices that ZIP exactly as set, without any map service | ec9e6716 |  |
| A140 | BUILT-OFF-SWITCH (`deliveryRulesOn`) | `src/lib/delivery-miles.ts` | `tests/main-proof-3-fees.test.ts`: A140 state, A141 bands, A142 per mile, A146 max distance, A143 order | 5543a914 | State NY: $20 lines. Built or tested today. |
| A141 | BUILT-OFF-SWITCH (`deliveryMilesOn`) | `src/lib/delivery-miles.ts` | `tests/main-proof-3-fees.test.ts`: A140 state, A141 bands, A142 per mile, A146 max distance, A143 order | 5543a914 | Straight-line miles from free map services (question Q1). Built or tested today. |
| A142 | BUILT-OFF-SWITCH (`deliveryMilesOn`) | `src/lib/delivery-miles.ts` | `tests/main-proof-3-fees.test.ts`: A140 state, A141 bands, A142 per mile, A146 max distance, A143 order | 5543a914 |  Built or tested today. |
| A143 | BUILT-OFF-SWITCH (`deliveryRuleOrder`) | `src/lib/delivery-miles.ts` | `tests/main-proof-3-fees.test.ts`: A140 state, A141 bands, A142 per mile, A146 max distance, A143 order | 5543a914 | Choice: written (today) or zip-distance-state-mile. Built or tested today. |
| A144 | BUILT-OFF-SWITCH (`freeDeliveryOverOn`) | `src/lib/order-thresholds.ts` | `tests/wf-order-thresholds.test.ts`: On: free at or over the amount, charged under it; no amount = as today | 0d2e91dc |  |
| A145 | BUILT-OFF-SWITCH (`minOrderOn`) | `src/lib/order-thresholds.ts` | `tests/wf-order-thresholds.test.ts`: On: under the minimum is refused with both amounts; at or over books | 0d2e91dc | Every New Booking order is a delivery. |
| A146 | BUILT-OFF-SWITCH (`deliveryMilesOn`) | `src/lib/delivery-miles.ts` | `tests/main-proof-3-fees.test.ts`: A140 state, A141 bands, A142 per mile, A146 max distance, A143 order | 5543a914 |  Built or tested today. |
| A147 | BUILT-OFF-SWITCH (`deliveryRulesOnly`) | `src/lib/delivery-rules.ts` | `tests/wf30-delivery-rules.test.ts`: an address outside every rule gets no automatic price (rules only), or today's steps (the default) | ec9e6716 | Plus outside-area refusal today (tests/pricing.test.ts: anything else is outside the area). |
| A148 | BUILT-OFF-SWITCH (`deliveryMethodsOn`, consolidated) | `src/lib/delivery-methods.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B59 delivery methods) | 1df6607c | Was FUTURE PHASE (CR-25) here; Main proof 2 built it (CR-B59): customer pickup and staffed service, each with its own fee and allowed items. |
| A149 | BUILT-OFF-SWITCH (`deliveryMethodsOn`, consolidated) | `src/lib/delivery-methods.ts` | `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B59 delivery methods) | 1df6607c | Was FUTURE PHASE (CR-25) here; Main proof 2 built customer pickup with its own fee (CR-B59). |
| A150 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: which orders each fee fits | 5543a914 | Fee names are draft wording. Built or tested today. |
| A151 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: which orders each fee fits | 5543a914 |  Built or tested today. |
| A152 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: which orders each fee fits | 5543a914 | Counts the sandbags the surface rules add (A458). Built or tested today. |
| A155 | BUILT | `src/lib/service-catalog.ts` | `tests/main-proof-3-fees.test.ts`: the Owner adds an Attendant service with its price and taxed choice; added to an order it keeps them | 5543a914 | Test written today. Built or tested today. |
| A156 | BUILT | `src/lib/service-catalog.ts` | `tests/main-proof-3-fees.test.ts`: the Owner adds an Attendant service with its price and taxed choice; added to an order it keeps them | 5543a914 | Test written today. Built or tested today. |
| A157 | BUILT-OFF-SWITCH (`damageWaiverOn`) | `src/lib/rule-types/damage-waiver.ts` | `tests/rule-types-damage-waiver.test.ts`: on New Booking orders: Off = none; On without approved words = none; On with words = one line | 25976f55 |  |
| A158 | BUILT-OFF-SWITCH (`damageWaiverOptional`) | `src/lib/rule-types/damage-waiver.ts` | `tests/main-proof-3-fees.test.ts`: A158 optional: not added by itself; offered in the order's Add Service list; Off = added as today | 5543a914 |  Built or tested today. |
| A159 | BUILT-OFF-SWITCH (`damageWaiverOn`) | `src/lib/rule-types/damage-waiver.ts` | `tests/main-proof-3-fees.test.ts`: A160 the waiver counts the item lines only (never delivery or services); A159 items left out | 5543a914 | List damageWaiverExcludedItems (empty = today). Built or tested today. |
| A160 | BUILT-OFF-SWITCH (`damageWaiverOn`) | `src/lib/rule-types/damage-waiver.ts` | `tests/main-proof-3-fees.test.ts`: A160 the waiver counts the item lines only (never delivery or services); A159 items left out | 5543a914 | Built before; test written today. Built or tested today. |
| A161 | BUILT-OFF-SWITCH (`minOrderOn`) | `src/lib/order-thresholds.ts` | `tests/rule-types-minimum-order.test.ts`: On: only orders under the amount are refused | 25976f55 | Blocks (no fee). |
| A162 | BUILT-OFF-SWITCH (`minOrderOn`) | `src/lib/order-thresholds.ts` | `tests/main-proof-3-fees.test.ts`: Off and empty = today; a ZIP or town minimum wins; total measures the whole total | 5543a914 | List minOrderByArea (empty = today). Built or tested today. |
| A163 | BUILT-OFF-SWITCH (`minOrderMeasure`) | `src/lib/order-thresholds.ts` | `tests/main-proof-3-fees.test.ts`: Off and empty = today; a ZIP or town minimum wins; total measures the whole total | 5543a914 | Choice: rentals (today) or total. Built or tested today. |
| A164 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: on New Booking orders: Off = none; On = the fees the order fits; a guest count typed later adds its fee once | 5543a914 |  Built or tested today. |
| A165 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: on New Booking orders: Off = none; On = the fees the order fits; a guest count typed later adds its fee once | 5543a914 |  Built or tested today. |
| A166 | BUILT | `src/lib/offers.ts` | `tests/item49-offers-list.test.ts`: a percent off on chosen weekdays applies only on those days; its name is the note | d99da8f3 |  |
| A167 | BUILT-OFF-SWITCH (`autoFeesOn`) | `src/lib/fees-tax.ts` | `tests/deep-check-a22-auto-fees.test.ts`: On: the fees for that day are added as lines; the manual and the turned-off fee are not | e46ee592 | A fee between two dates; holiday prices also via durationPricingOn. |
| A170 | BUILT-OFF-SWITCH (`couponRulesOn`, consolidated) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts` (A170-A174), `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B60), `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 | Until date existed (couponsOn); start date new. One coupon-conditions module with Main proof 2 CR-B60 (the same switch key was used for different code). Off: a coupon with conditions is refused. |
| A171 | BUILT-OFF-SWITCH (`couponRulesOn`, consolidated) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts` (A170-A174), `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B60), `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 | Uses in all and per customer. One coupon-conditions module with Main proof 2 CR-B60 (the same switch key was used for different code). Off: a coupon with conditions is refused. |
| A172 | BUILT-OFF-SWITCH (`couponRulesOn`, consolidated) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts` (A170-A174), `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B60), `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 | Minimum spend. One coupon-conditions module with Main proof 2 CR-B60 (the same switch key was used for different code). Off: a coupon with conditions is refused. |
| A173 | BUILT-OFF-SWITCH (`couponRulesOn`, consolidated) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts` (A170-A174), `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B60), `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 | Items (names or numbers); a percent counts only their lines; per unit from Main proof 2. One coupon-conditions module with Main proof 2 CR-B60 (the same switch key was used for different code). Off: a coupon with conditions is refused. |
| A174 | BUILT-OFF-SWITCH (`couponRulesOn`, consolidated) | `src/lib/coupons.ts`, `src/lib/order-discounts.ts` | `tests/main-proof-3-prices.test.ts` (A170-A174), `tests/proof2-cr-b43-b44-b59-b60-b62-pricing.test.ts` (CR-B60), `tests/main-proof-all-consolidation.test.ts` "On, all conditions together" | 010159d8 | Weekdays. One coupon-conditions module with Main proof 2 CR-B60 (the same switch key was used for different code). Off: a coupon with conditions is refused. |
| A176 | BUILT | `src/lib/pricing.ts` | `tests/pricing.test.ts`: 8.125% tax, rounded to the cent | f2b53fdc |  |
| A179 | BUILT-OFF-SWITCH (`taxBasis`) | `src/lib/fees-tax.ts` | `tests/main-proof-3-prices.test.ts`: A179 destination (today) uses the zone rate; origin uses the business's rate | 0b42d8cc | Choice: destination (today) or origin. Built or tested today. |
| A181 | BUILT-OFF-SWITCH (`taxExemptReasonsOn`) | `src/lib/tax-exempt-reasons.ts` | `tests/main-proof-3-prices.test.ts`: Off refuses; On keeps a reason from the list on an exempt order, logged | 0b42d8cc | Server function and Why This Price; no picker on the order page yet (FOR Admin). Built or tested today. |
| A183 | BUILT-OFF-SWITCH (`taxCategoriesOn`) | `src/lib/tax-categories.ts` | `tests/wf34-tax-categories.test.ts`: On: a non-taxable item on a taxed order adds no tax (live total) | ec9e6716 |  |
| A184 | BUILT-OFF-SWITCH (`taxOverrideOn`) | `src/lib/tax-override.ts` | `tests/wf37-tax-override.test.ts`: with a reason: saved, total moved, logged with before and after, who and why; nothing charged | fec7534b |  |
| A185 | BUILT | `src/lib/orders.ts` | `tests/audit-h2.test.ts`: items changed after pricing: the total follows (same delivery fee, tax on the new amount) | f2b53fdc |  |
| A186 | BUILT-OFF-SWITCH (`taxPerLineOn`) | `src/lib/tax-lines.ts` | `tests/main-proof-3-prices.test.ts`: A186 each line's part of the order's tax adds up to the stored tax; untaxed lines carry none | 0b42d8cc | Shown in Why This Price (priceTraceOn). Built or tested today. |
| A187 | BUILT-OFF-SWITCH (`priceTaxDisplay`) | `src/lib/tax-lines.ts` | `tests/main-proof-3-prices.test.ts`: A187 added (today) or included | 0b42d8cc | Staff helper only; customer display waits for wording approval (draft D2). Built or tested today. |
| A189 | BUILT-OFF-SWITCH (`feeRulesOn`) | `src/lib/rule-types/fee-rules.ts` | `tests/main-proof-3-fees.test.ts`: which orders each fee fits | 5543a914 | A percent of chosen items as its own line (question Q2). Built or tested today. |
| A192 | BUILT-OFF-SWITCH (`extraCategoriesOn`) | `src/lib/extra-categories.ts` | `tests/main-proof-3-prices.test.ts`: Off = only its own category; On = also its extra categories; the website page reads it | 0b42d8cc |  Built or tested today. |
| A193 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A114 templates for many items, A193 a category's price (with A192 extra categories); the item's own line wins | 0b42d8cc | Also wet/dry two listings with own prices (A200). Question Q5. Built or tested today. |
| A199 | BUILT-OFF-SWITCH (`variationsOn`) | `src/lib/item-variations.ts` | `tests/main-proof-3-stock.test.ts`: Off = none; On = the other versions; New Booking's nearest options read them | 2541763e | Data in New Booking's nearest options; the box's display is FOR Admin. Built or tested today. |
| A200 | BUILT | `src/lib/availability.ts` | `tests/item41-addons-shared-stock.test.ts`: a stock group chosen in Admin makes items share one unit, and is logged | e40cb5ec |  |
| A201 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/main-proof-3-stock.test.ts`: Off (today): the course and a part are counted on their own; On: booking a part blocks the whole course that day, and the course blocks its parts | 2541763e | The course is a package of its parts; test written today. Built or tested today. |
| A202 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/main-proof-3-stock.test.ts`: Off (today): the course and a part are counted on their own; On: booking a part blocks the whole course that day, and the course blocks its parts | 2541763e |  Built or tested today. |
| A203 | BUILT-OFF-SWITCH (`accessoryStockCheck`) | `src/lib/accessory-stock.ts` | `tests/main-proof-3-stock.test.ts`: a house that needs the one Birthday Panel: two such bookings on one day, the second is refused | 2541763e | A panel is its own Catalog item (with units if wanted); test written today. Built or tested today. |
| A204 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/main-proof-3-stock.test.ts`: Off (today): the course and a part are counted on their own; On: booking a part blocks the whole course that day, and the course blocks its parts | 2541763e |  Built or tested today. |
| A205 | BUILT | `src/lib/availability.ts` | `tests/item41-addons-shared-stock.test.ts`: a stock group chosen in Admin makes items share one unit, and is logged | e40cb5ec | Cousin items = a stock group. |
| A207 | BUILT-OFF-SWITCH (`accessoryStockCheck`) | `src/lib/accessory-stock.ts` | `tests/wf16-accessory-stock.test.ts`: On: 2 blowers, 3 houses: two bookings fit on Dec 11, 2027, the third is refused with the reason | 885bd312 | Required add-ons also: item41 (type add-ons can be marked required). |
| A208 | BUILT-OFF-SWITCH (`packingListPartsOn`, consolidated) | `src/lib/packing-list.ts` | `tests/main-proof-3-stock.test.ts`: Off = the items only; On = staff-only lines for accessories and numbered package contents; `tests/main-proof-1-builds.test.ts` (WF-119); `tests/main-proof-all-consolidation.test.ts` "all On together" (with `pullSheetItemsOn`) | 2541763e | Accessories are never order lines, so never on customer papers. Built or tested today. Also serves WF-119 (Main proof 1's `packingListAccessoriesOn` was the same feature and was removed). |
| A209 | BUILT-OFF-SWITCH (`nestedAccessoriesOn`) | `src/lib/accessory-needs.ts` | `tests/main-proof-3-stock.test.ts`: Off: the cord a blower needs is not counted for a house; On: it is, so a second house that day is refused | 2541763e |  Built or tested today. |
| A230 | BUILT | `src/lib/units.ts` | `tests/units.test.ts`: the database refuses the same unit twice on the same day | f2b53fdc |  |
| A231 | BUILT | `src/lib/units.ts` | `tests/units.test.ts`: only the Owner adds units; stock follows the Available units | f2b53fdc | Items without units are counted by quantity. |
| A240 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/cr2-packages.test.ts`: On: two packages that share the only maze, one wins on a day, the other is refused with the reason | 666be126 |  |
| A241 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/main-proof-3-prices.test.ts`: A242 a package priced by its contents, A241 below the sum of its items | 0b42d8cc | A package has its own price (CR-2); contents = 90% rule with rateRulesOn. Built or tested today. |
| A242 | BUILT-OFF-SWITCH (`rateRulesOn`) | `src/lib/rule-types/rate-rules.ts` | `tests/main-proof-3-prices.test.ts`: A242 a package priced by its contents, A241 below the sum of its items | 0b42d8cc |  Built or tested today. |
| A243 | BUILT-OFF-SWITCH (`nestedPackagesOn`) | `src/lib/package-contents.ts` | `tests/main-proof-3-stock.test.ts`: Off: the Mega Pack (Party Pack + course) is not counted by its contents; On: the castle inside the Party Pack inside it counts | 2541763e |  Built or tested today. |
| A244 | BUILT-OFF-SWITCH (`packageExtrasOn`) | `src/lib/package-options.ts` | `tests/main-proof-3-stock.test.ts`: Off = none; On = the reminders for the booked packages; New Booking adds them to its message | 2541763e |  Built or tested today. |
| A245 | BUILT-OFF-SWITCH (`packageUnpackOn`) | `src/lib/package-options.ts` | `tests/main-proof-3-stock.test.ts`: Off refused; On: the package becomes its items at the package's price, then a choice is swapped at the same price; the default contents never change | 2541763e | Server functions; order-page buttons FOR Admin. Built or tested today. |
| A246 | BUILT-OFF-SWITCH (`packageUnpackOn`) | `src/lib/package-options.ts` | `tests/main-proof-3-stock.test.ts`: Off refused; On: the package becomes its items at the package's price, then a choice is swapped at the same price; the default contents never change | 2541763e |  Built or tested today. |
| A247 | BUILT-OFF-SWITCH (`packingListPartsOn`, consolidated) | `src/lib/packing-list.ts` | `tests/main-proof-3-stock.test.ts`: Off = the items only; On = staff-only lines for accessories and numbered package contents; `tests/main-proof-1-builds.test.ts` (WF-119); `tests/main-proof-all-consolidation.test.ts` "all On together" (with `pullSheetItemsOn`) | 2541763e | Order set in packageContentsOrder. Built or tested today. Also serves WF-119 (Main proof 1's `packingListAccessoriesOn` was the same feature and was removed). |
| A248 | BUILT-OFF-SWITCH (`packagesOn`) | `src/lib/packages.ts` | `tests/cr2-packages.test.ts`: On: two packages in one booking that need the one maze are refused whole; an edit that would do it is rolled back | 666be126 | Quantity x contents. |
| A249 | BUILT-OFF-SWITCH (`packageExtrasOn`) | `src/lib/package-options.ts` | `tests/main-proof-3-stock.test.ts`: Off = none; On = the reminders for the booked packages; New Booking adds them to its message | 2541763e |  Built or tested today. |
| A251 | BUILT | `src/lib/stock-lock.ts` | `tests/reserve.int.test.ts`: only one of several simultaneous callers gets the last unit | f2b53fdc | Runs on Postgres in the Race tests job (CR-18). |
| A252 | BUILT | `src/lib/stock-lock.ts` | `tests/race-pos-phone.int.test.ts`: Admin New Booking and phone callers race for the last unit: exactly one wins | b432043e | POS-vs-phone race on Postgres. |

## Rows That Were Missing and What Was Built

Every one of these had no file and test proving it on `e31f7731`. Each is now built and tested, Off by default (or a choice at today's value), registered in `src/lib/settings.ts`, `src/lib/config-registry.ts`, `src/lib/config-explanations.ts` and (switches) `tests/wf-new-plan-switches-off.test.ts`.

- `textSecondNumberOn`: A43
- `waiverRefundByDiscountOn`: A108
- `rateRulesOn`: A110, A112, A114, A115, A116, A117, A121, A122, A124, A193, A242
- `discountAfterTaxOn`: A131
- `priceFormulaOn`: A135
- `deliveryRulesOn`: A140
- `deliveryMilesOn`: A141, A142, A146
- `deliveryRuleOrder`: A143
- `feeRulesOn`: A150, A151, A152, A164, A165, A189
- `(test only)`: A155, A156
- `damageWaiverOptional`: A158
- `damageWaiverOn`: A159, A160
- `minOrderOn`: A162
- `minOrderMeasure`: A163
- `couponRulesOn`: A170, A171, A172, A173, A174
- `taxBasis`: A179
- `taxExemptReasonsOn`: A181
- `taxPerLineOn`: A186
- `priceTaxDisplay`: A187
- `extraCategoriesOn`: A192
- `variationsOn`: A199
- `packagesOn`: A201, A202, A204, A241
- `accessoryStockCheck`: A203
- `packingListPartsOn`: A208, A247
- `nestedAccessoriesOn`: A209
- `nestedPackagesOn`: A243
- `packageExtrasOn`: A244, A249
- `packageUnpackOn`: A245, A246

New settings that go with them (lists and choices, empty or today's value): `rateRules`, `extraCategories`, `feeRules` (customer wording, draft), `damageWaiverExcludedItems`, `minOrderByArea`, `minOrderMeasure` (rentals), `warehouseLatLng`, `deliveryRuleOrder` (written), `taxBasis` (destination), `priceTaxDisplay` (added), `taxExemptReasons`, `nestedPackageContents`, `packageExtras`, `packageChoices`, `packageContentsOrder`, `itemVariations`. New staff event-detail fields: Rental Starts, Rental Ends.

## Totals

Checked 95. BUILT 18. BUILT-OFF-SWITCH 75. PLANNED 0. FUTURE PHASE 2. CONFLICT-SWITCH 0. Still MISSING 0. (After the consolidation: A148 and A149 moved from FUTURE PHASE to BUILT-OFF-SWITCH, built by Main proof 2 as CR-B59.)

- Rows that were missing (built or tested today): 57.
- New tests: 45, in `tests/main-proof-3-prices.test.ts` (19), `tests/main-proof-3-fees.test.ts` (14) and `tests/main-proof-3-stock.test.ts` (12).
- Costs: none bought or turned on. Every rule uses no paid service. Driving distance (instead of the straight line) would need Google Distance Matrix or Routes: about $5 per 1,000 requests after Google's free monthly allowance and a paid billing account; not built. The driver app costs are in `docs/future-apps-backend.md` (Apple $99 a year, Google Play $25 once, only for store apps).
- Drafts (customer-facing words, not used until Abraham approves): D1 the fee line names in `feeRules` (marked wording, so saved as a draft). D2 showing prices with the tax included to customers (`priceTaxDisplay` is staff-only until approved). The damage waiver line name stays the existing draft. No phone prompt was added. No customer message was sent; no charge, refund, void or delete.
- Rejected (Abraham's Part 0): none of these rows asks for customer logins or self-service booking; nothing of that kind was built.
- Migrations: none.

## Questions for Abraham

1. Delivery by miles (A141, A142, A146): straight-line miles from the free map services (built), or driving miles from a paid service (not built)? And where exactly is the warehouse (`warehouseLatLng`)?
2. Special local tax (A189): New York has no amusement tax on rentals that we know of; is a separate percent line (built through `feeRules`) wanted, and on which items? Ask the accountant.
3. Overnight pricing (A117): almost every rental is picked up the next day. Built as "the pickup day is after the event day". Should it mean something else (for example a rental kept past 9 PM)?
4. Manual price on one item (A129, A133): today the Owner sets the whole rentals amount by hand. Is a per-item price by hand also wanted?
5. Category-specific pricing (A193): built two ways, a separate listing that shares stock (wet/dry, A200) and a category price rule with extra categories. Which way should staff use?
6. Texts to a second number (A43): every order and payment text would go to each saved other phone. Should payment links go too, or only reminders?
7. Screens: the order-page buttons for A108 (waiver back as a discount), A181 (exempt reason) and A245/A246 (change a package on one order), and showing versions (A199) in New Booking's options box, are for the Admin section; the server functions are built and tested.

## Consolidation Notes (Dec 3, 2026)

- `couponRulesOn` (A170-A174) and Main proof 2's `couponRulesOn` (CR-B60) were two different implementations under one
  key; they are now one module in `src/lib/coupons.ts` covering the union. With the switch Off, a coupon with conditions
  is refused (it used to be accepted with its conditions ignored here; refusing never gives a discount the Owner limited).
- The price step: `src/lib/rule-types/line-prices.ts` applies a customer's own price, then a day and season price
  (including Main proof 1's weekday runs), then a rate rule, the first that applies, once a line.
- `src/lib/sms.ts`: reviewed; with `textSecondNumberOn` Off, `sendMessage` makes the same one send with the same
  arguments as before (`tests/sms-second-number-off.test.ts`).
