import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 06:00, A31 (docs half; config-explanations.ts is the Admin session's file): the phone never offers
 * Thursday to Sunday, but the switch's explanation on All settings said "Customers booking a Thursday on the phone and in
 * New booking". The explanation now says New booking only. Proof by a simulated call: with the switch ON, a caller
 * booking a Thursday gets a Friday pickup at one day's price and no Thursday to Sunday note.
 */
const h = vi.hoisted(() => ({ session: { callSid: "CA-a31", orderId: null as number | null, step: "", data: {} as Record<string, unknown> } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { OFFER_NOTES } from "@/lib/offers";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550231" });
const THU = "2027-01-14"; // a plain Thursday (no Chanukah, Chol Hamoed or Yom Tov near it)
let castle = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
});

describe("A31: Thursday to Sunday is New booking only", () => {
  it("the All settings explanation says New booking only, never the phone", () => {
    const e = CONFIG_EXPLANATIONS.offerThuSunOn!;
    expect(e.where).toContain("New booking only");
    expect(e.where).toContain("The phone does not offer it");
    expect(e.where).not.toContain("on the phone and in New booking");
  });

  it("simulated call with the switch ON: a Thursday booked by phone is picked up Friday at one day's price, no offer", async () => {
    await saveSetting("offerThuSunOn", true);
    await call("add", {}, `p=${castle}&d=${THU}&q=1`);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, h.session.orderId!));
    expect(o.eventDate).toBe(THU);
    expect(o.pickupDate).toBe("2027-01-15");
    expect(o.subtotalCents).toBe(20000);
    expect(o.offerNote ?? "").not.toBe(OFFER_NOTES.thuSun);
  });
});
