import { BUSINESS_NAME, config } from "@/lib/config";
import { dualDate, messageDate } from "@/lib/dual-date";
import { formatPhone } from "@/lib/phone";
import { orderNumber, type getOrderWithItems } from "@/lib/orders";
import { orderPath } from "@/lib/order-path";

type Full = NonNullable<Awaited<ReturnType<typeof getOrderWithItems>>>;
const money = (c: number | null | undefined) => `${(c ?? 0) < 0 ? "-" : ""}$${(Math.abs(c ?? 0) / 100).toFixed(2)}`;

/**
 * The order details emailed to the business when an order is paid (Abraham's checklist: "email the business the
 * order details"). Goes only to the business (ADMIN_EMAIL), never to customers. English and Hebrew dates.
 */
export function businessOrderEmail(full: Full, paidCents: number, hebrew = true): { subject: string; text: string } {
  const o = full.order;
  // Admin > Message Triggers > Dates (owner_email): both dates by default, as always
  const day = (iso: string, style: "long" | "short" = "long") => (hebrew ? dualDate(iso, style) : messageDate(iso, false));
  const num = orderNumber(o.id);
  const c = full.customer;
  const lines = [
    `New paid order #${num} (${o.channel === "PHONE" ? "booked by phone" : o.channel === "WEB" ? "booked on the website" : "booked in person"})`, // a website order (Dec 1, 2026): as the order page says
    "",
    `Delivery: ${day(o.eventDate)}${o.deliveryTime ? ` at ${o.deliveryTime}` : ""}`,
    `Pickup: ${day(o.pickupDate)}`,
    `Address: ${o.deliveryAddress || "not given"}`,
    "",
    `Customer: ${c?.name || "no name"}`,
    `Phone: ${c?.phone ? formatPhone(c.phone) : "not given"}`,
    `Email: ${c?.email || "not given"}`,
    "",
    "Items:",
    ...full.items.map((i) => `  ${i.qty} x ${i.name} at ${money(i.unitPriceCents)}`),
    // Custom-amount services (Nov 26, 2026), numbered in the order added; this email goes to the business only
    ...(full.services ?? []).filter((s) => s.amountCents >= 0).map((s, n) => `  Service ${n + 1}: ${s.name} ${money(s.amountCents)}${s.taxable ? "" : " (not taxed)"}${s.note ? `. Note: ${s.note}` : ""}`),
    // order discounts (Dec 2, 2026): each discount its own line, with the reason
    ...(full.services ?? []).filter((s) => s.amountCents < 0).map((s) => `  Discount: ${money(s.amountCents)}${s.note ? ` (${s.note})` : ""}`),
    "",
    `Rentals: ${money(o.subtotalCents)}`,
    `Delivery: ${money(o.deliveryFeeCents)}`,
    `Sales tax: ${money(o.taxCents)}`,
    `Total: ${money(o.totalCents || o.subtotalCents)}`,
    `Paid now: ${money(paidCents)}`,
    ...(o.notes ? ["", `Notes: ${o.notes}`] : []),
    "",
    `Open the order: ${config.baseUrl()}${orderPath(o.id)}`,
  ];
  return { subject: `${BUSINESS_NAME}: new paid order #${num} for ${day(o.eventDate, "short")}`, text: lines.join("\n") };
}
