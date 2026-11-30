import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 06:00 A2 (board items 24, 28.2; Abraham Nov 29, 10:29 / 10:45 PM): the Mutze Shabbes delivery time
 * "every place". A Saturday-night booking made on the phone saved no delivery time (order page, delivery list empty).
 * Hark, 6:55 AM: one place writes the label (staffMutze's deliveryLabel, as New booking), written "Shabbos" (Abraham, Nov 30,
 * 12:42 AM: "Shabbes" is only for recordings), so the phone and New booking save identical words.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(new Date("2026-11-30T16:00:00Z")); // Monday noon, New York
  await seedPhoneCatalog();
});

const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

describe("A2: a phone booking for Motzei Shabbos keeps its delivery time", () => {
  it("Chanukah Saturday Dec 5, 2026: the saved order has the same delivery time the caller heard", async () => {
    const r = await simulateCall({ sid: "CAa2mutze01", from: "+18455550142", keys: ["1", "1", "1", null, "1", "1205", "1", ...CHECKOUT, "1", "1"], before: () => at(new Date(Date.now() + 8000)) });
    expect(r.problems, transcript(r)).toEqual([]);
    const NOTICE = PROMPTS.saturday_mutze_notice.text.split("{time}")[0].trim();
    const line = r.steps.flatMap((s) => s.said).find((l) => l.startsWith(NOTICE));
    const time = /at (\d{1,2}:\d{2} [AP]M)\.$/.exec(line ?? "")?.[1];
    expect(time, transcript(r)).toBeTruthy();
    const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    expect(o.eventDate).toBe("2026-12-05");
    expect(o.status, transcript(r)).toBe("PENDING_PAYMENT");
    expect(o.deliveryTime).toBe(`Mutze Shabbos, delivery from ${time}`);
    expect(o.deliveryTime).not.toMatch(/Shabbes/);
    // New booking for the same Saturday night saves the identical words
    const { createBookingAction } = await import("@/app/admin/(app)/pos/actions");
    const pos = await createBookingAction({ name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", phone: "845-555-0144", address: "12 Forest Road, Monroe", date: "2026-12-05", items: { [o.id ? (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)))[0].productId : 0]: 1 }, payment: "later" } as never);
    expect(pos.ok, pos.message).toBe(true);
    const [p] = await db.select().from(schema.orders).where(eq(schema.orders.id, pos.orderId!));
    expect(p.deliveryTime).toBe(o.deliveryTime);
  });
  it("a weekday phone booking still has no delivery time set by the phone", async () => {
    const r = await simulateCall({ sid: "CAa2weekday1", from: "+18455550143", keys: ["1", "1", "1", null, "1", "1208", "1", ...CHECKOUT, "1", "1"], before: () => at(new Date(Date.now() + 8000)) });
    expect(r.problems, transcript(r)).toEqual([]);
    const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    expect(o.eventDate).toBe("2026-12-08");
    expect(o.deliveryTime).toBeNull();
  });
});
