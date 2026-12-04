import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #10 (season rules), deep audit: a whole simulated phone call. Off (today): the caller books the item for
 * Sunday Dec 20. On, with the item's category closed that day: the call does not book it. Nothing else changes. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { saveSetting } from "@/lib/settings";
import { PROMPTS } from "@/lib/ivr/prompts";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T16:00:00Z")); // Monday Dec 14, 11 AM New York
  process.env.HUP_CALENDAR_NOW = "2026-12-14T16:00:00Z";
  await seedPhoneCatalog();
});

let n = 0;
async function callFor(mmdd: string) {
  const c = `CAsr${String(++n).padStart(4, "0")}`;
  const r = await simulateCall({ sid: c, from: `+1845558${c.slice(-4)}`, keys: ["1", "1", "1", null, "1", mmdd, "1"], endCall: false, maxSteps: 40 });
  const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, c));
  const ids = ((s?.data as { dayOrderIds?: number[] } | null)?.dayOrderIds ?? []).concat(s?.orderId ? [s.orderId] : []);
  const orders = ids.length ? await db.select().from(schema.orders).where(inArray(schema.orders.id, [...new Set(ids)])) : [];
  return { r, orders };
}

describe("season rules on a phone call", () => {
  it("Off: the caller's item is held for Sunday Dec 20, as today", async () => {
    const { r, orders } = await callFor("1220");
    expect(r.problems).toEqual([]);
    expect(orders.filter((o) => o.eventDate === "2026-12-20").length).toBeGreaterThan(0);
  });
  it("On, the category closed Dec 15 to Jan 10: nothing is held for Dec 20, and the call has no crash or dead end", async () => {
    // the item the call picks (the Soft Hop): its whole category is closed
    const [item] = await db.select().from(schema.products).where(eq(schema.products.id, 4));
    await saveSetting("seasonRules" as never, `c:${item.categoryId}: 12-15 to 01-10` as never);
    await saveSetting("seasonRulesOn" as never, true as never);
    const { r, orders } = await callFor("1220");
    expect(r.problems).toEqual([]);
    expect(orders.filter((o) => o.eventDate === "2026-12-20")).toHaveLength(0);
    // the caller hears today's approved "taken" path (closest item or nearest date), the same as a fully booked item
    const last = r.steps.at(-1)!;
    expect(last.action).toBe("booked");
    expect(last.said.join(" ")).toContain(PROMPTS.item_taken.text.split("{")[0].trim());
    await saveSetting("seasonRulesOn" as never, false as never);
  });
});
