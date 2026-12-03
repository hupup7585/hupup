/**
 * Pricing service (plan row 29: WF-1, WF-2, CR-1). Owns what a booking costs: the live quote, the recalculation of a
 * saved order, the "Why This Price" trace (WF-36), the total breakdown (CR-13) and the CR-12 pipeline. Channels: the
 * phone line (src/lib/ivr), Admin (New Booking, order page), the website and /api/v1/staff/availability (office price).
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

// Quote
export { quoteBooking, totalsFor, bookingDeliveryCents, addressProblem, pricingProblem } from "@/lib/order-pricing";
export type { BookingQuote } from "@/lib/order-pricing";

// Recalculate a saved order
export { ensurePriced, ensureGroupPriced, repriceGroupWaiting, roundGroupTaxOnce } from "@/lib/order-pricing";
export { recalcSubtotal, refreshOrderTotals, addOnChargeCents } from "@/lib/orders";

// Trace (WF-36)
export { priceTrace, priceTraceOn, priceTraceVisible } from "@/lib/price-trace";
export type { PriceStep, PriceStepKind } from "@/lib/price-trace";

// Breakdown (CR-13) and the CR-12 pipeline
export { totalBreakdown } from "@/lib/total-breakdown";
export type { TotalBreakdown } from "@/lib/total-breakdown";
export { priceToday, priceSpec71, pipelineInputFor, applyPricingOrderSpec71, comparePricingOrders, pricingOrderSpec71On } from "@/lib/price-pipeline";
export type { PipeInput, PipeResult, PipeStep } from "@/lib/price-pipeline";
