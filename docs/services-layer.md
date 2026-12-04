# Domain Services Layer

Plan row 29: WF-1, WF-2 and CR-1 (`docs/spec-plan-main.md`). Acceptance: "The full test suite passes unchanged; the
phone, Admin and website call the same `orders`, `inventory` and `pricing` services."

## What It Is

`src/lib/services/` is one module per business area. Each module only re-exports the existing functions from
`src/lib/*.ts` under one roof: no copied logic, no wrappers, no new switches, nothing a customer or staff member can
see. A function reached through a service is the very same function object as the original, so every channel that
calls it gets exactly today's behavior. `tests/wf1-services-layer.test.ts` checks this by reference equality for
every export, and checks that each service file holds nothing but `export { ... } from "@/lib/..."` lines.

Import the one module you need (`@/lib/services/orders`), not the index (`@/lib/services`), so a route loads only
its own area. The index groups them by name (`orders`, `availability`, `pricing`, `payments`, `customers`,
`deliveries`) for callers that want several.

## What Each Service Owns

| Service | Owns | From | Channels |
| --- | --- | --- | --- |
| `orders` | Create (`createOrderWithItems`, `reserveItem`); read (`getOrderWithItems`); edit items and dates (`editOrderItems`, `tryOrdersUndone`); move a whole order to another day (`moveForWeather`); status and holds (`setOrderStatus`, `cancelHold`, `releaseExpired`, `recheckHolds`, `keepCartHeld`, `cancelledByStaff`, `checkStatusChange`, `isAllowedChange`, `statusChangeRefusal`, `statusRulesOn`, `putOnHold`, `changeHoldEnd`, `releaseHold`, `expireStaffHolds`); one order's price (`setHandPrice`, `handPriceBlocked`, `handPriceOn`, `pricesFrozen`, `orderUntaxedCents`) | `orders.ts`, `weather-day.ts`, `order-status-rules.ts`, `staff-hold.ts`, `hand-price.ts` | Phone, Admin, website, `/api/v1/staff` |
| `availability` | Check (`checkBookable`, `bookableQty`, `pickupDateFor`); usage (`getUsage`, `sharedUsage`, `usedOn`, `freeOnDay`, `lastHeldDay`, `stockGroupIds`); stock view (`stockView`); alternatives (`itemFreeOn`, `nearestFreeDay`, `nearbyDays`, `nearestSize`) | `availability.ts`, `stock-view.ts`, `alternatives.ts` | Phone, Admin, website, `/api/v1/staff/availability` |
| `pricing` | Quote (`quoteBooking`, `totalsFor`, `bookingDeliveryCents`, `addressProblem`, `pricingProblem`); recalc (`ensurePriced`, `ensureGroupPriced`, `repriceGroupWaiting`, `roundGroupTaxOnce`, `recalcSubtotal`, `refreshOrderTotals`, `addOnChargeCents`); trace (`priceTrace`, `priceTraceOn`, `priceTraceVisible`); breakdown and pipeline (`totalBreakdown`, `priceToday`, `priceSpec71`, `pipelineInputFor`, `applyPricingOrderSpec71`, `comparePricingOrders`, `pricingOrderSpec71On`) | `order-pricing.ts`, `orders.ts`, `price-trace.ts`, `total-breakdown.ts`, `price-pipeline.ts` | Phone, Admin, website, `/api/v1/staff/availability` (office price) |
| `payments` | Read-only views (`orderPayments`, `paymentWay`, `getPaymentGroup`, `payingDays`, `balanceDueCents`); links as they exist (`paymentLink`, `payPageLink`, `currentInvoiceLink`). Charging, refunds and `markPaid` are not in this layer | `order-payments.ts`, `orders.ts`, `balance-due.ts`, `sola.ts`, `rental-terms.ts`, `invoice-link.ts` | Phone, Admin, pay page and `/paid` |
| `customers` | `upsertCustomer`, contacts and type (`listContacts`, `addContact`, `removeContact`, `setCustomerType`), note (`saveCustomerNote`, `customerNotesFor`), discounts (`discountForOrder`, `discountForPhone`), timeline (`moreTimeline`), duplicates (`findDuplicateCustomers`, `mergeCustomers`) | `orders.ts`, `customer-contacts.ts`, `customer-note.ts`, `customer-discounts.ts`, `customer-timeline.ts`, `duplicate-customers.ts` | Phone, Admin, website, `/api/v1/staff/customers` |
| `inventory` (CR-B17) | Units and statuses, blocked dates, limited accessories, packages, buffers, unit care and inspection | `units.ts`, `stock-blocks.ts`, `accessory-stock.ts`, `packages.ts`, `rental-buffers.ts`, `unit-care.ts` | Admin, phone and website through availability |
| `documents` (CR-B17) | Invoices, quotes and statements, the invoice link, signed copies and changes records | `invoices.ts`, `invoice-link.ts`, `signed-copy.ts` | Admin, pay page and `/paid` |
| `notifications` (CR-B17) | Sending a text or an email with every existing check | `notify.ts`, `sms.ts` | Phone, Admin, website forms, jobs |
| `routing` (CR-B17) | Delivery run links (no paid map service) | `delivery-route.ts` | Admin Deliveries |
| `reports` (CR-B17) | The Reports list and each report | `reports.ts` | Admin Reports |
| `audit` (CR-B17) | The order's field-by-field history | `order-field-history.ts` | Admin |
| `deliveries` | Stop steps (`markStopDone`, `setStopStage`, `stagesFor`, `recordStage`); which stops and whose (`toDeliver`, `onDeliveries`, `isMyStop`, `hasAnyStop`, `staffDeliveryDay`, `staffToday`) | `delivery-stop-steps.ts`, `delivery-stages.ts`, `delivery-stops.ts`, `drivers.ts`, `mutze-night.ts` | Admin Deliveries, `/api/v1/staff/deliveries` |

Changing an order's dates today goes through `editOrderItems` (it takes the event and pickup dates) and, for a whole
order, `moveForWeather`. The planned `changeOrderDates()` (CR-11) is not built; when it is, it belongs in `orders`.

## Callers Moved (Dec 3, 2026)

One-line import changes only, in Main-owned files:

- `src/app/api/v1/staff/availability/route.ts`: `checkBookable`, `pickupDateFor` from `services/availability`;
  `quoteBooking` from `services/pricing`.
- `src/app/api/v1/staff/orders/[id]/route.ts`: `getOrderWithItems` from `services/orders`; `hasAnyStop` from
  `services/deliveries`.
- `src/app/api/v1/staff/deliveries/route.ts`: `toDeliver`, `isMyStop`, `stagesFor`, `staffDeliveryDay`,
  `staffToday` from `services/deliveries`.
- `src/app/api/v1/staff/deliveries/[orderId]/[stop]/route.ts`: `setStopStage` from `services/deliveries`.
- `src/lib/price-trace.ts`: `getOrderWithItems`, `pricesFrozen`, `orderUntaxedCents` from `services/orders`.

The staff API now takes its domain code only from `src/lib/services`; the rest of its imports are plumbing (the
database, ids, dates, settings, `api-v1.ts` and `api-v1-views.ts`). The test keeps it that way.

## Baseline: Direct Imports Still Left

Files under `src/` that import `@/lib/orders`, `@/lib/availability` or `@/lib/order-pricing` directly (static or
`await import`), not counting those three files and `src/lib/services/`: **86** on Dec 3, 2026. The guard in
`tests/wf1-services-layer.test.ts` (`BASELINE`) fails when a new one appears; when a caller moves, lower the number.

They fall into three groups:

1. **Engine modules that stay.** Files the services re-export from, or that the engine itself uses, keep importing
   the internals directly (moving them would make the services import themselves): `alternatives.ts`,
   `delivery-stages.ts`, `delivery-stop-steps.ts`, `drivers.ts`, `hand-price.ts`, `price-pipeline.ts`,
   `stock-view.ts`, `weather-day.ts`, `stock-lock.ts`, `accessory-stock.ts`, `packages.ts`, `rental-buffers.ts`,
   `stock-blocks.ts`, `units.ts`, `offers.ts`, `order-discounts.ts`, `rule-types/damage-waiver.ts`,
   `thu-sun-reprice.ts`, `recheck-lines.ts`, `tax-override.ts`, `delivery-override.ts`.
2. **Next to migrate (owned by other sessions; not touched now to avoid conflicts):**
   - Phone: `src/lib/ivr/flow.ts`.
   - Admin pages and actions: `src/app/admin/(app)/` `ProblemCards.tsx`, `page.tsx`, `bookings-by-date/page.tsx`,
     `bookkeeping/actions.ts`, `bookkeeping/page.tsx`, `calendar/page.tsx`, `calls/page.tsx`, `catalog/actions.ts`,
     `customers/[id]/page.tsx`, `orders/[id]/page.tsx`, `orders/actions.ts`, `orders/consent-actions.ts`,
     `orders/staff-promo-actions.ts`, `phone/live/page.tsx`, `phone/phonepay/page.tsx`, `pos/PosForm.tsx`,
     `pos/actions.ts`, `pos/edit-actions.ts`, `pos/page.tsx`, `search/page.tsx`, `units/page.tsx`; and
     `src/app/admin/deliveries/actions.ts`, `src/app/admin/deliveries/page.tsx`.
   - Website, pay page and `/paid`: `src/app/pay/[orderId]/actions.ts`, `src/app/pay/[orderId]/page.tsx`,
     `src/app/paid/page.tsx`, `src/app/paid/file/route.ts`, `src/lib/online-booking.ts`.
   - Other routes: `src/app/api/admin/orders.csv/route.ts`, `src/app/api/admin/photos/[id]/route.ts`,
     `src/app/api/cron/frequent/route.ts`, `src/app/api/cron/release-holds/route.ts`.
3. **Shared helpers (payments, texts, reports), later:** `address-checks.ts`, `card-status.ts`,
   `customer-card-edit.ts`, `hangup-checks.ts`, `job-rerun.ts`, `late-payment.ts`, `order-email.ts`,
   `outage-import.ts`, `paid-after-cutoff.ts`, `pay-link-open.ts`, `payment-reminders.ts`, `payment-result.ts`,
   `payments-closed.ts`, `phone-receipt.ts`, `phonepay-watch.ts`, `pos-quotes.ts`, `problem-cards.ts`, `refunds.ts`,
   `reports.ts`, `saved-card.ts`, `signed-copy.ts`, `sola-automatch.ts`, `sola-confirm.ts`, `sola-notice.ts`,
   `sola-phonepay.ts`, `sola.ts`, `stripe-backup.ts`, `stripe-ops.ts`, `stripe-pay-voice.ts`, `tax-exempt.ts`,
   `unmatched-phone-charges.ts`, `voicemail.ts`.

## Migration Plan

1. **Now (done):** the layer, the reference-equality test, the staff API and `price-trace.ts` moved, the baseline.
2. **Each later change, by the session that owns the file:** when a file in group 2 or 3 is edited anyway, change
   its `@/lib/orders` / `@/lib/availability` / `@/lib/order-pricing` import to the matching
   `@/lib/services/<area>` import (the same names; a one-line change), then lower `BASELINE`. If a name is missing
   from a service, add it there as one more re-export, never as a new function.
3. **Then the phone line** (`ivr/flow.ts`) in one sitting with the phone session, with `tests/main-menu.test.ts`.
4. **Last, CR-1's move into `src/domain/<module>`:** only once no caller outside the engine imports the internals
   (group 1 left alone), the files can move behind the services without touching any caller.

New logic (CR-11 `changeOrderDates()`, WF-13 version checks) is written in the engine files as before and exported
through the matching service, so every channel gets it the same way.
