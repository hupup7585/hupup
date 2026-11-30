import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00, deep-check column: review of the main session's 57fef9fd (welcome back keeps a Mutze Shabbos
 * Saturday cart). Two whole simulated calls: call 1 books a balloon for Motzei Shabbos Dec 5, 2026 (Chanukah) and hangs
 * up; call 2 from the same number takes welcome back and checks out. The order must be that Saturday night, picked up
 * Sunday, at the same price, with the shared Mutze Shabbos delivery time (A2). */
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

describe("welcome back with a Mutze Shabbos Saturday cart, whole calls", () => {
  it("call 1 leaves Dec 5 in the cart; call 2 resumes it and checks out: Saturday night, pickup Sunday, delivery time saved", async () => {
    const from = "+18455550161";
    const one = await simulateCall({ sid: "CAwbmz1", from, keys: ["1", "1", "1", null, "1", "1205", "1", null], before: () => at(new Date(Date.now() + 8000)) });
    expect(one.problems, transcript(one)).toEqual([]);
    const [first] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    expect(first.eventDate).toBe("2026-12-05");
    const price = first.subtotalCents;
    at(new Date(Date.now() + 30 * 60_000)); // half an hour later
    const two = await simulateCall({ sid: "CAwbmz2", from, keys: ["1", "1", null, "1", ...CHECKOUT.slice(2), "1", "1"], before: () => at(new Date(Date.now() + 8000)) });
    expect(two.problems, transcript(two)).toEqual([]);
    const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
    expect(o.callSid, transcript(two)).toBe("CAwbmz2");
    expect([o.eventDate, o.pickupDate, o.status], transcript(two)).toEqual(["2026-12-05", "2026-12-06", "PENDING_PAYMENT"]);
    expect(o.subtotalCents).toBe(price);
    expect(o.deliveryTime).toMatch(/^Mutze Shabbos, delivery from \d{1,2}:\d{2} PM$/);
  });
});
