import { beforeAll, describe, expect, it, vi } from "vitest";

/* Box 149 (Abraham, Nov 30, 2026, 12:52 PM ET, final): "one and a half days" is said only when Friday + Mutze Shabbes is
 * charged as one and a half days (the Admin setting, 1.5 by default). Any other setting plays the plain line
 * fri_mutze_price_plain ("For Friday and Mutze Shabbes, your total is {price}. ...") with that setting's total; pieces 2
 * and 3 are box 149's own. Whole simulated call steps (box 150 key 2), in-memory database. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAb149", fromNumber: "+18455550149", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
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
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { handleVoice } from "@/lib/ivr/flow";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550149" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));

// Decision 38 (Abraham, Nov 29, 2026): boxes 150 and 149 no longer play in Chanukah; they stay for Chol Hamoed. A Chol
// Hamoed Friday before a plain Shabbes: Friday April 14, 2028 (Pesach); the old Chanukah Friday now gets the normal check
const CHANUKAH_FRIDAY = "2028-04-14"; // (name kept) Chol Hamoed Pesach 2028; Shabbes April 15 is not Yom Tov
const REAL_CHANUKAH_FRIDAY = "2026-12-11";
const PLAIN_FRIDAY = "2026-11-27";
let castle = 0;
let boat = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [pb] = await db.insert(schema.categories).values({ name: "Paddle Boats", spokenName: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: pb.id, name: "Paddle boat", priceCents: 10000, quantity: 2, active: true, sortOrder: 1 }).returning())[0].id;
});

import { PIECE_ALIAS, PROMPTS } from "@/lib/ivr/prompts";
const setDays = async (v: string) => db.insert(schema.appSettings).values({ key: "holidayFridayMutzeDays", value: v as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v as never } });
const box149 = async () => said(await call("date-confirm", { Digits: "2" }, `p=${castle}&d=${CHANUKAH_FRIDAY}&f=1`));
const PICKUP = "Your rental will be picked up on Sunday, April sixteenth, at 9:00 AM. Please make sure it is ready outside on time.";

describe("box 149: one and a half days only when it is charged that way", () => {
  it("the default (1.5): today's line, 300 dollars for a 200-dollar castle", async () => {
    await setDays("1.5");
    expect(await box149()).toContain(`For Friday and Mutze Shabbes, you will be charged for only one and a half days, a total of 300 dollars. ${PICKUP}`);
  });
  it("set to 2 days: the plain line, 400 dollars, never 'one and a half days'", async () => {
    await setDays("2");
    const s = await box149();
    expect(s).toContain(`For Friday and Mutze Shabbes, your total is 400 dollars. ${PICKUP}`);
    expect(s.join(" ")).not.toMatch(/one and a half/);
  });
  it("set to 3 days: the plain line, 600 dollars", async () => {
    await setDays("3");
    const s = await box149();
    expect(s).toContain(`For Friday and Mutze Shabbes, your total is 600 dollars. ${PICKUP}`);
    expect(s.join(" ")).not.toMatch(/one and a half/);
    await setDays("1.5");
  });
  it("the plain line's exact words, approved (not waiting), and its pieces 2 and 3 are box 149's", () => {
    expect(PROMPTS.fri_mutze_price_plain.text).toBe("For Friday and Mutze Shabbes, your total is {price}. Your rental will be picked up on {date}, at 9:00 AM. Please make sure it is ready outside on time.");
    expect((PROMPTS.fri_mutze_price_plain as { pending?: boolean }).pending).toBeFalsy();
    expect(PIECE_ALIAS["fri_mutze_price_plain#2"]).toBe("fri_mutze_price#2");
    expect(PIECE_ALIAS["fri_mutze_price_plain#3"]).toBe("fri_mutze_price#3");
  });
});
