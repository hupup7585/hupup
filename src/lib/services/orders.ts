/**
 * Orders service (plan row 29: WF-1, WF-2, CR-1). Owns an order's life: create, edit (items and dates), move to
 * another day, status changes, holds and the one-order price. Channels: the phone line (src/lib/ivr), Admin (New
 * Booking, Edit Order, POS, Weather Day), the website booking and the /api/v1/staff routes.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

// Create
export { createOrderWithItems, reserveItem } from "@/lib/orders";
export type { ReserveResult } from "@/lib/orders";

// Read
export { getOrderWithItems, orderNumber, orderTextPhone } from "@/lib/orders";

// Edit (items, and the event and pickup dates: editOrderItems takes both)
export { editOrderItems, tryOrdersUndone } from "@/lib/orders";
export type { TryResult } from "@/lib/orders";

// Change dates (a whole order moved to another day, Weather Day; it goes through editOrderItems)
export { moveForWeather } from "@/lib/weather-day";

// Status and holds
export { setOrderStatus, cancelHold, releaseExpired, recheckHolds, keepCartHeld, cancelledByStaff } from "@/lib/orders";
export { checkStatusChange, isAllowedChange, statusChangeRefusal, statusRulesOn } from "@/lib/order-status-rules";
export { putOnHold, changeHoldEnd, releaseHold, expireStaffHolds } from "@/lib/staff-hold";

// Price of one order (the hand price, the price lock once confirmed, the untaxed part)
export { setHandPrice, handPriceBlocked, handPriceOn } from "@/lib/hand-price";
export { pricesFrozen, orderUntaxedCents } from "@/lib/orders";

// Main proof (Dec 3, 2026): the lifecycle steps, Mark Lost and Reopen (CR-B46, CR-B53); quote holds (CR-B47); one
// order's own buffer days (CR-B41); the event list for staff apps (CR-B138, ED-26); pull sheet extras (CR-B51)
export { lifecycleOf, orderStep, markOrderLost, reopenOrder } from "@/lib/rental-lifecycle";
export { holdForQuote, activeQuoteHold } from "@/lib/quote-hold";
export { setOrderBufferDays } from "@/lib/order-buffers";
export { eventFeed, eventFeedOn } from "@/lib/event-feed";
export { repeatOrder, repeatDates } from "@/lib/recurring-orders";
