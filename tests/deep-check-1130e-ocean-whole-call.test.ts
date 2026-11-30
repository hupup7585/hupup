import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A12, whole simulated call: with the 200-ball set turned off in Admin, a caller books a balloon,
 * presses 9 for ocean balls and 2: the 500 set is added at its own price, and the menu never says 200. */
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

describe("A12 whole call: ocean balls with one set off", () => {
  it("balloon, then 9 and 2 adds the 500 set; the menu leaves out 200", async () => {
    const [p200] = await db.select().from(schema.products).where(eq(schema.products.name, "200 ocean balls"));
    const [p500] = await db.select().from(schema.products).where(eq(schema.products.name, "500 ocean balls"));
    await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, p200.id));
    const r = await simulateCall({ sid: "CAa12ocean1", from: "+18455550152", keys: ["1", "1", "1", null, "1", "1208", "1", "9", "2"], endCall: false, maxSteps: 40, before: () => at(new Date(Date.now() + 8000)) });
    expect(r.problems, transcript(r)).toEqual([]);
    const heard = r.steps.flatMap((s) => s.said).join(" ");
    expect(heard, transcript(r)).toMatch(/500 balls/);
    expect(heard).not.toMatch(/200 balls/);
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.productId, p500.id));
    expect(items, transcript(r)).toHaveLength(1);
    expect(await db.select().from(schema.orderItems).where(eq(schema.orderItems.productId, p200.id))).toHaveLength(0);
  });
});
