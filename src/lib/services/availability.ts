/**
 * Availability service (plan row 29: WF-1, WF-2, CR-1). Owns "is it free": the bookable check a save uses, the day
 * by day usage, the stock view (owned, booked, held, kept, free) and the nearby free alternatives. Channels: the
 * phone line (src/lib/ivr), Admin (New Booking, Calendar, Stock View), the website and /api/v1/staff/availability.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). The locks taken on save stay inside the orders service's create and
 * edit. tests/wf1-services-layer.test.ts checks this.
 */

// Check
export { checkBookable, bookableQty, pickupDateFor } from "@/lib/availability";

// Usage
export { getUsage, sharedUsage, usedOn, freeOnDay, lastHeldDay, stockGroupIds } from "@/lib/availability";
// Which orders hold stock (the same filter every count reads; Main proof 4, A255 conflict orders)
export { ACTIVE_ORDER_SQL } from "@/lib/availability";
export type { Usage, UsageMap } from "@/lib/availability";

// Stock view (WF-23)
export { stockView } from "@/lib/stock-view";
export type { StockCell, StockRow } from "@/lib/stock-view";

// Alternatives when an item is taken
export { itemFreeOn, nearestFreeDay, nearbyDays, nearestSize } from "@/lib/alternatives";

// Main proof CR-B49: the staff item search (free, owned, price, details, accessories, alternatives, conflicts)
export { searchItems, itemSearchOn } from "@/lib/item-search";
