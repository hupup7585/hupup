/**
 * Payments service (plan row 29: WF-1, WF-2, CR-1). Read-only views of what was paid and what is still due, and the
 * payment and pay page links as they are made today. Charging, refunds and markPaid stay where they are (card
 * processor webhooks and Admin actions) and are not part of this layer. Channels: the phone line (pay by phone and
 * texted links), Admin (order page, POS), the website pay page and /paid.
 *
 * A thin layer only: every name below is the existing function from src/lib/*.ts, re-exported as the same function
 * (no copy, no wrapper, no behavior change). tests/wf1-services-layer.test.ts checks this.
 */

// Read-only views
export { orderPayments, paymentWay } from "@/lib/order-payments";
export type { OrderPayment } from "@/lib/order-payments";
export { getPaymentGroup, payingDays } from "@/lib/orders";
export { balanceDueCents } from "@/lib/balance-due";

// Links, as they exist
export { paymentLink } from "@/lib/sola";
export { payPageLink } from "@/lib/rental-terms";
export { currentInvoiceLink } from "@/lib/invoice-link";
