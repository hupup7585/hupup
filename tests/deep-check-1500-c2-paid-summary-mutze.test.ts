import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 3:00 PM C2 (website / payments, claimed by claude/bold-ride-b340xq): the new paid summary (/paid,
 * confirmation text and email) said "Pickup: Saturday, December 12, 9:00 AM" for a Friday rental on Chanukah, telling
 * the customer to have the rental picked up on Shabbos. Every other path says Mutze Shabbos with its time
 * (pickupSentence). Now the summary uses the same time; a Saturday delivery with no saved time shows the Mutze Shabbos
 * delivery time, not the morning window. The deep-check session fixed it too (709f857f): its version is kept, this
 * test runs on it. Same labels, no new words. In-memory database; every text and email caught.
 */
const h = vi.hoisted(() => ({ texts: [] as string[], emails: [] as { subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (_to: string, subject: string, text: string, _a?: unknown, o?: { card?: { text: string } | null }) => (h.emails.push({ subject, text: o?.card ? `${text}\n\n${o.card.text}` : text }), { sent: true }),
}));

import { db, schema } from "@/lib/db";
import { paymentReceivedNotices } from "@/lib/payment-result";
import { paidSummary, paidSummaryText } from "@/lib/paid-summary";
import { mutzePickupTime, pickupSentence } from "@/lib/pay-breakdown";
import { mutzeDeliveryAt } from "@/lib/staff-mutze";
import { getSettings } from "@/lib/settings";
import { calendarDefaults } from "@/lib/jewish-calendar";

const day = (eventDate: string, pickupDate: string, deliveryTime: string | null = null) => ({
  order: { id: 1, eventDate, pickupDate, deliveryTime, deliveryAddress: "12 Forest Road, Monroe", paidCents: 20000, totalCents: 20000, subtotalCents: 20000, status: "CONFIRMED" },
  items: [{ qty: 1, name: "Castle Bounce House" }],
});
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

describe("C2: Mutze Shabbos times in the paid summary", () => {
  it("Friday Dec 11, 2026 (Chanukah), picked up Saturday night: the Mutze Shabbos pickup time, never 9:00 AM", () => {
    const s = calendarDefaults() as never;
    const time = mutzePickupTime("2026-12-12", s)!;
    expect(time).toMatch(/PM$/);
    const t = paidSummaryText(paidSummary("1201", [day("2026-12-11", "2026-12-12")], s));
    expect(t).toMatch(new RegExp(`Pickup: .*December 12.*, ${time}$`, "m"));
    expect(t).not.toMatch(/Pickup: .*December 12.*9:00 AM/);
    expect(pickupSentence([{ pickupDate: "2026-12-12" }], s)).toContain(time); // the same time as every other path
  });

  it("a Saturday night delivery with no saved time: the Mutze Shabbos delivery time, not the morning window", () => {
    const s = calendarDefaults() as never;
    const t = paidSummaryText(paidSummary("1202", [day("2026-12-05", "2026-12-06")], s));
    expect(t).toMatch(new RegExp(`Delivery: .*December 5.*${clock(mutzeDeliveryAt("2026-12-05", s))}`));
    expect(t).not.toMatch(/Delivery: .*December 5.*9:00 AM/);
  });

  it("weekdays unchanged: delivery 9:00 AM – 12:00 PM, pickup 9:00 AM; a saved clock time kept", () => {
    const t = paidSummaryText(paidSummary("1203", [day("2026-12-22", "2026-12-23"), day("2026-12-05", "2026-12-06", "7:05 PM")]));
    expect(t).toMatch(/Delivery: .*December 22.*, 9:00 AM – 12:00 PM/);
    expect(t).toMatch(/Pickup: .*December 23.*, 9:00 AM/);
    expect(t).toMatch(/Delivery: .*December 5.*, 7:05 PM/);
  });

  it("the real confirmation text and email after a payment (Admin settings): Mutze Shabbos pickup time", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: "+18455551212", email: "customer@example.com" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-11", pickupDate: "2026-12-12", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, paidCents: 20000 }).returning();
    await paymentReceivedNotices(o.id, 20000);
    const time = mutzePickupTime("2026-12-12", (await getSettings()) as never)!;
    const text = h.texts.find((t) => t.includes("Pickup:"))!;
    const email = h.emails.find((e) => /confirmed$/.test(e.subject))!;
    for (const body of [text, email.text]) {
      expect(body).toMatch(new RegExp(`Pickup: .*December 12.*, ${time}`));
      expect(body).not.toMatch(/Pickup: .*December 12.*9:00 AM/);
    }
  });
});
