import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 29, 2026, 14:58, V13 as a whole simulated call: a phone booking ends with the payment link (Payment
 * pending); Sola's report cannot be read when its hold runs out. The hold waits for Sola up to an hour past its end,
 * then the items come free (they were held for good before), and the Owner is emailed once.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (_t: string, s: string) => (h.emails.push(s), { sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { releaseExpired } from "@/lib/orders";

const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("V13: a phone booking's payment link hold with Sola's report down", () => {
  it("call to the payment link; the hold ends with Sola down: kept within the hour, released after it; one Owner email", async () => {
    const r = await simulateCall({
      sid: "CAv13",
      from: "+18455580013",
      keys: ["1", "1", "1", null, "1", "0119", "2", "9", "1", "0", ...CHECKOUT, "1", "1", null, null],
      before: () => {
        vi.setSystemTime(new Date(Date.now() + 8000));
        process.env.HUP_CALENDAR_NOW = new Date().toISOString();
      },
    });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(r.steps.flatMap((s) => s.said).join(" ")).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAv13"));
    expect(o.status).toBe("PENDING_PAYMENT");
    process.env.SOLA_API_KEY = "test-key";
    process.env.ADMIN_EMAIL = "owner@example.com";
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ xResult: "E", xError: "Sola is down" })));
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const get = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    // the hold ended 10 minutes ago: kept for Sola
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 10 * 60_000) }).where(eq(schema.orders.id, o.id));
    await releaseExpired();
    expect((await get()).status).toBe("PENDING_PAYMENT");
    // an hour and a half later: released, the items free again
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 90 * 60_000) }).where(eq(schema.orders.id, o.id));
    await releaseExpired();
    err.mockRestore();
    vi.unstubAllGlobals();
    expect((await get()).status).toBe("CANCELLED");
    expect(h.emails.filter((e) => e.includes("Sola's report could not be read"))).toHaveLength(1);
  });
});
