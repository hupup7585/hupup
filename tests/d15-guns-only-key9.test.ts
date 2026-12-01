import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Decision 96 (D15, Abraham, Nov 30, 2026, 9:11 PM): a guns-only laser set (no maze) gets the same key 9 offer as every
 * other laser set (Nov 26, 2026) and never "To add another, press 1." Whole simulated call: a guns-only set whose name
 * gives no 6 / 4 size is added by phone; box 25 plays the existing key 9 line; 9 adds the set.
 *
 * (Setup copied from nov26-laser-key9.) Key 9 "add another laser set" (Abraham, Nov 26, 2026). Right after any laser set is added, box 25 offers one more,
 * before the same-day and another-day lines: the same size the caller just picked ("second" at the catalog price,
 * "third" at half price), else the other size with the sold-out line, else nothing; at most 3 sets. Every laser menu
 * on the phone works as spoken: each key does what its line says, the price said is the price charged, and the cart
 * total is what was said.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAd15", fromNumber: "+18455550177", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));

import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS, RETIRED_PROMPTS, promptArea } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAd15", ...body }, callSid: "CAd15", from: "+18455550177" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gatherAction = (xml: string) => xml.match(/<Gather [^>]*action="([^"]+)"/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

/** Follow redirects until the caller hears a menu (a Gather); returns that screen. */
async function follow(action: string, body: Record<string, string> = {}, q = "") {
  let xml = await call(action, body, q);
  for (let i = 0; i < 8 && !xml.includes("<Gather"); i++) {
    const to = redirect(xml);
    if (!to) break;
    const [a, qs = ""] = to.split("?");
    xml = await call(a, {}, qs);
  }
  return xml;
}
/** Press a key on the screen just heard (its Gather action, with the same query). */
async function press(screen: string, digit: string) {
  const [a, qs = ""] = gatherAction(screen)!.split("?");
  return follow(a, { Digits: digit }, qs);
}
/** The first answer to a key (before any redirect is followed). */
async function pressOnce(screen: string, digit: string) {
  const [a, qs = ""] = gatherAction(screen)!.split("?");
  return call(a, { Digits: digit }, qs);
}

const KEEP = "To keep shopping, for same day, press 1. For another day, press 2.";
const ids = { guns6: 0, guns4: 0, guns8: 0 };
const lines = async () => db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, h.session.orderId!)).orderBy(schema.orderItems.id);
void RETIRED_PROMPTS;
void promptArea;
void reserveItem;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  const made = await db
    .insert(schema.products)
    .values([
      { categoryId: laser.id, name: "6 Laser Guns", priceCents: 11000, quantity: 3, active: true, sizeOrder: 1 },
      { categoryId: laser.id, name: "4 Laser Guns", priceCents: 7500, quantity: 3, active: true, sizeOrder: 2 },
      { categoryId: laser.id, name: "8 Laser Guns", priceCents: 13000, quantity: 3, active: true, sizeOrder: 3 },
    ])
    .returning();
  [ids.guns6, ids.guns4, ids.guns8] = made.map((x) => x.id);
  await saveSetting("laserThirdSetHalfOn", true);
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
});

describe("decision 96 (D15): a guns-only set with no maze gets the key 9 offer", () => {
  it("a guns-only set (no 6 / 4 in its name) added by phone: the key 9 offer, never 'To add another, press 1.'; 9 adds a set", async () => {
    const screen = await follow("add", {}, `p=${ids.guns8}&d=2027-07-13&q=1`);
    const s = said(screen).filter((x) => x !== DELIVERY_SOMEONE_HOME);
    expect(s.join(" ")).not.toContain(PROMPTS.second_laser.text);
    expect(s.join(" ")).not.toContain(PROMPTS.laser_second_set.text);
    expect(s[1]).toBe("To add a second six-pack of laser guns for 110 dollars, press 9."); // the existing key 9 line (lset_nomaze_second_6)
    expect(s[2]).toBe(KEEP);
    await press(screen, "9");
    expect((await lines()).map((l) => l.productId)).toEqual([ids.guns8, ids.guns6]);
  });
  it("the six-packs taken that day: the four-pack key 9 line instead (the same existing lines), never 'To add another'", async () => {
    const date = "2027-07-20";
    for (let i = 0; i < 3; i++) {
      const r = await reserveItem({ orderId: null, productId: ids.guns6, qty: 1, eventDate: date, channel: "PHONE", holdExpiresAt: new Date(Date.now() + 3600_000), callSid: `CAd15other${i}` });
      expect(r.ok).toBe(true);
    }
    const screen = await follow("add", {}, `p=${ids.guns8}&d=${date}&q=1`);
    const s = said(screen).filter((x) => x !== DELIVERY_SOMEONE_HOME);
    expect(s.join(" ")).not.toContain(PROMPTS.second_laser.text);
    expect(s[1]).toBe("To add a second four-pack of laser guns for 75 dollars, press 9.");
  });
});
