import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision D16 (Abraham, Sun Nov 29, 2026, 3:03 PM ET): a Friday booking whose payment link was refused because Shabbes
 * was starting may still be paid in the one hour after Shabbes ends, like every other Shabbes payment link (same reopen
 * rule, same approved words), also when its hold had already ended before the refusal: only if its items are still
 * free (claimIfStillFree); otherwise the existing expired / "items were booked" handling. A Shabbes that runs into Yom
 * Tov keeps the Yom Tov rule (no one-hour reopen; decision 32 open). New York times, Friday Jan 15, 2027: cut-off
 * 4:22 PM; Shabbes ends (Rabbeinu Tam) Saturday 6:05 PM; the hour ends 7:05 PM.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", "user-agent": "UA" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { payToken } from "@/lib/rental-terms";
import { linkExpired } from "@/lib/late-payment";
import { getPaymentGroup } from "@/lib/orders";
import { paymentsClosed, reopenRefusedShabbesLink } from "@/lib/payments-closed";
import { agreeAndPayAction } from "@/app/pay/[orderId]/actions";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
};
async function agree(orderId: number): Promise<string> {
  try {
    const r = await agreeAndPayAction(orderId, payToken(orderId), true);
    return r?.error ? `error: ${r.error}` : "no answer";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? (e as Error).message);
    return /NEXT_REDIRECT/.test(digest) ? `redirect: ${digest}` : `throws: ${digest}`;
  }
}
let n = 0;
/** A Friday-delivery booking with one castle (1 in stock), its link's hold ending at `holdEnds`. */
async function fridayBooking(eventDate: string, holdEnds: Date) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${++n}`, sortOrder: n }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${n}`, priceCents: 15000, quantity: 1 }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 15000, totalCents: 15000, deliveryAddress: "12 Forest Road, Monroe, NY 10950", holdExpiresAt: holdEnds })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  return { o, p };
}
const hold = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.toISOString().slice(0, 16);

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupsandbox";
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("D16: a Friday booking's link refused for Shabbes", () => {
  it("its hold had ended before Shabbes: refused at 4:25 PM; in the hour after Shabbes it is payable (items free), held to 7:05 PM", async () => {
    at("2027-01-15T19:00:00Z"); // Friday 2:00 PM: link sent, held 10 minutes (ends 2:10 PM, nobody paid)
    const { o } = await fridayBooking("2027-01-15", new Date("2027-01-15T19:10:00Z"));
    at("2027-01-15T21:25:00Z"); // 4:25 PM: opened after the cut-off
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    at("2027-01-16T23:35:00Z"); // Saturday 6:35 PM: Shabbes is out
    expect(await agree(o.id)).toMatch(/^redirect: .*hupupsandbox/); // before the decision: "This payment link has expired."
    expect(await hold(o.id)).toBe("2027-01-17T01:05"); // to the end of the two hours (8:05 PM; Abraham, Dec 1, 2026, 11:04 PM ET)
  });

  it("its item was booked by someone else meanwhile: nothing comes back, the existing expired handling", async () => {
    at("2027-01-15T19:00:00Z");
    const { o, p } = await fridayBooking("2027-01-15", new Date("2027-01-15T19:10:00Z"));
    at("2027-01-15T21:25:00Z");
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-15", pickupDate: "2027-01-15", subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    at("2027-01-16T23:35:00Z");
    expect(await reopenRefusedShabbesLink([o.id])).toEqual([]);
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders)).toBe(true);
    expect(await agree(o.id)).toBe("error: This payment link has expired.");
  });

  it("outside the two hours (8:10 PM Saturday): not brought back", async () => {
    at("2027-01-15T19:00:00Z");
    const { o } = await fridayBooking("2027-01-15", new Date("2027-01-15T19:10:00Z"));
    at("2027-01-15T21:25:00Z");
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    at("2027-01-17T01:10:00Z");
    expect(await reopenRefusedShabbesLink([o.id])).toEqual([]);
    expect(await agree(o.id)).toBe("error: This payment link has expired.");
  });

  it("a hold still running at the refusal works as before (held to the end of the hour, payable after Shabbes)", async () => {
    at("2027-01-15T21:20:00Z");
    const { o } = await fridayBooking("2027-01-15", new Date("2027-01-15T21:30:00Z"));
    at("2027-01-15T21:25:00Z");
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    expect(await hold(o.id)).toBe("2027-01-17T01:05");
    at("2027-01-16T23:35:00Z");
    expect(await agree(o.id)).toMatch(/^redirect: .*hupupsandbox/);
  });

  it("Shabbes running into Yom Tov (Rosh Hashanah, Sat-Sun Oct 2-3, 2027): Q21 (Dec 1, 2026): not Saturday night; right after Yom Tov ends Sunday night, for two hours", async () => {
    at("2027-10-01T16:00:00Z"); // Friday Oct 1, noon: link sent, held 10 minutes
    const { o } = await fridayBooking("2027-10-01", new Date("2027-10-01T16:10:00Z"));
    at("2027-10-01T22:30:00Z"); // Friday 6:30 PM: Shabbes and Yom Tov
    const closed = await paymentsClosed();
    expect(closed!.reopens!.toLocaleDateString("en-CA", { timeZone: "America/New_York" })).toBe("2027-10-03");
    expect(closed!.until!.getTime() - closed!.reopens!.getTime()).toBe(120 * 60_000);
    expect(await agree(o.id)).toMatch(/^error: /);
    at("2027-10-03T01:00:00Z"); // Saturday 9:00 PM: still Yom Tov, closed
    expect(await reopenRefusedShabbesLink([o.id])).toEqual([]);
    expect(await agree(o.id)).toMatch(/^error: /);
    at(new Date(closed!.reopens!.getTime() + 10 * 60_000).toISOString()); // Sunday night, Yom Tov out: brought back while free
    expect(await reopenRefusedShabbesLink([o.id])).toEqual([o.id]);
    expect(await agree(o.id)).toMatch(/^redirect: /);
  });
});
