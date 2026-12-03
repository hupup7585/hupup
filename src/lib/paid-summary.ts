/*
 * Abraham, Nov 30, 2026, 12:56 and 12:57 PM ET (Hark): after a payment-link payment, the paid page, the confirmation
 * text and the confirmation email show the key facts: order number, items, amount paid and balance, delivery date and
 * time (Mutze Shabbos: the clock time), pickup date and time, delivery address, and "Please make sure someone is home
 * to receive it." (delivery only). Only labels already approved for customers are used ("Order", "Item", "Delivery",
 * "Pickup", "Paid", "Total due"); the address sits under the delivery row and the items need no heading, so no new
 * customer words are added. Written text says Shabbos (writtenShabbos).
 */
import { mutzeLabelShown } from "@/lib/pa-options";
import { rentalTimes } from "@/lib/rental-days";
import { hebrewOn } from "@/lib/message-dates";
import { messageDate } from "@/lib/dual-date";
import { writtenShabbos } from "@/lib/written-shabbos";
import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { mutzePickupTime } from "@/lib/pay-breakdown";
import { staffMutze } from "@/lib/staff-mutze";

type Day = {
  order: { id: number; eventDate: string; pickupDate: string; deliveryTime: string | null; deliveryAddress: string | null; paidCents: number; totalCents: number | null; subtotalCents: number; status: string };
  items: { qty: number; name: string }[];
  services?: { name: string }[];
};

export type PaidSummaryDay = { orderId: number; eventDate: string; pickupDate: string; deliveryTime: string; pickupTime: string; address: string | null; items: string[] };
export type PaidSummary = { number: string; days: PaidSummaryDay[]; paidCents: number; balanceCents: number; delivered: boolean; someoneHome: string | null; /** new plan item 39: Hebrew date too */ hebrew?: boolean };

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** The key facts of a paid order (its live days only). */
const isSaturday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 6;

/**
 * The key facts of a paid order (its live days only). With the settings (`s`), a day picked up on a Saturday (Friday
 * rentals on Chanukah and Chol Hamoed) says the Mutze Shabbos pickup time, as the pickup sentence does, never 9:00 AM
 * on Shabbos; a Saturday-night booking with no saved time says the Mutze Shabbos delivery time the phone and New
 * booking save (deep check Nov 30 15:00 C2).
 */
export function paidSummary(number: string, days: Day[], s?: Record<string, unknown>): PaidSummary {
  const { window: DELIVERY_WINDOW, pickupBy: PICKUP_BY } = rentalTimes(s); // item 42: Delivery settings > Rental days
  const live = days.filter((d) => !(d.order.status === "CANCELLED" && d.order.paidCents === 0));
  const mutzeDelivery = (iso: string) => {
    if (!s || !isSaturday(iso)) return null;
    const m = staffMutze(iso, { ...s, staffMutzeEveryWeek: true } as never);
    return m.ok ? m.deliveryLabel : null;
  };
  const pickupAt = (iso: string) => (s && isSaturday(iso) ? mutzePickupTime(iso, s as never) : null) ?? PICKUP_BY;
  const out = live.map((d) => ({
    orderId: d.order.id,
    eventDate: d.order.eventDate,
    pickupDate: d.order.pickupDate,
    // a Mutze Shabbos booking keeps its clock time on the order; every other day is the usual morning window
    // Pricing audit PA-29: the Owner's choice of how the Mutze Shabbos delivery label is written ("today" = as saved)
    deliveryTime: mutzeLabelShown(d.order.deliveryTime?.trim() || mutzeDelivery(d.order.eventDate) || DELIVERY_WINDOW, s ?? {}),
    pickupTime: pickupAt(d.order.pickupDate),
    address: d.order.deliveryAddress?.trim() || null,
    items: [...d.items.map((i) => (i.qty > 1 ? `${i.qty} × ${writtenShabbos(i.name)}` : writtenShabbos(i.name))), ...(d.services ?? []).map((s) => writtenShabbos(s.name))],
  }));
  const delivered = out.some((d) => d.address);
  return {
    number,
    days: out,
    paidCents: live.reduce((n, d) => n + d.order.paidCents, 0),
    balanceCents: live.reduce((n, d) => n + Math.max(0, (d.order.totalCents ?? d.order.subtotalCents) - d.order.paidCents), 0),
    delivered,
    someoneHome: delivered ? DELIVERY_SOMEONE_HOME : null,
    hebrew: hebrewOn("paid_summary", s?.messageDates),
  };
}

/** Plain text, one key fact per line (the confirmation text and the email's text part). */
export function paidSummaryText(s: PaidSummary): string {
  const out: string[] = [`Order #${s.number}`];
  for (const d of s.days) {
    for (const i of d.items) out.push(`Item: ${i}`);
    out.push(`Delivery: ${messageDate(d.eventDate, s.hebrew === true)}, ${d.deliveryTime}`);
    if (d.address) out.push(d.address);
    out.push(`Pickup: ${messageDate(d.pickupDate, s.hebrew === true)}, ${d.pickupTime}`);
  }
  out.push(`Paid: ${money(s.paidCents)}`);
  if (s.balanceCents > 0) out.push(`Total due: ${money(s.balanceCents)}`);
  if (s.someoneHome) out.push(s.someoneHome);
  return out.join("\n");
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The email's summary card: label and value rows in the brand colors. Abraham (Dec 2, 2026, long list item 5, via Main):
 * the key facts in bold (order, delivery and pickup dates and times, paid and the amount due); the items semibold as
 * before. The words do not change.
 */
export function paidSummaryHtml(s: PaidSummary): string {
  const row = (label: string, value: string, key = true) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#4A6A8F;vertical-align:top;white-space:nowrap">${esc(label)}</td><td style="padding:6px 0;color:#123D73;font-weight:${key ? 700 : 600}">${key ? `<strong>${value}</strong>` : value}</td></tr>`;
  const rows: string[] = [row("Order", `#${esc(s.number)}`)];
  for (const d of s.days) {
    for (const i of d.items) rows.push(row("Item", esc(i), false));
    rows.push(row("Delivery", `${esc(messageDate(d.eventDate, s.hebrew === true))}, ${esc(d.deliveryTime)}${d.address ? `<br><span style="font-weight:400">${esc(d.address)}</span>` : ""}`));
    rows.push(row("Pickup", `${esc(messageDate(d.pickupDate, s.hebrew === true))}, ${esc(d.pickupTime)}`));
  }
  rows.push(row("Paid", esc(money(s.paidCents))));
  if (s.balanceCents > 0) rows.push(row("Total due", esc(money(s.balanceCents))));
  return [
    `<div style="max-width:480px;border:1px solid #D6E8FA;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45">`,
    `<div style="height:6px;background:#FFD84D"></div>`,
    `<table role="presentation" style="width:100%;border-collapse:collapse;margin:8px 16px">${rows.join("")}</table>`,
    s.someoneHome ? `<p style="margin:0;padding:12px 16px;background:#F2F8FF;color:#123D73;font-weight:600">${esc(s.someoneHome)}</p>` : "",
    `</div>`,
  ].join("");
}
