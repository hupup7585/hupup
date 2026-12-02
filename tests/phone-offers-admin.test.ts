import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan 9C item 24 (Abraham, Dec 2, 2026): Phone > Offers During the Call. Setup from d15-guns-only-key9.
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
  session: { callSid: "CA924", fromNumber: "+18455550924", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));

import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { getSettings, saveSetting } from "@/lib/settings";
import { readFileSync } from "node:fs";
import { phoneOffers } from "@/lib/phone-offers";
import { saveOffersAction, undoOffersAction } from "@/app/admin/(app)/phone/offers/actions";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS, RETIRED_PROMPTS, promptArea } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA924", ...body }, callSid: "CA924", from: "+18455550924" });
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

const ids = { guns6: 0, guns4: 0, guns8: 0 };
void RETIRED_PROMPTS;
void promptArea;
void reserveItem;
void press;
void pressOnce;
void eq;
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const ALL_ON = { phoneOfferSecondDayOn: "on", phoneOfferLaserSetOn: "on", phoneOfferSecondOneOn: "on", phoneOfferOceanOn: "on", phoneOfferOceanRepeat: "once", phoneOfferLaserMaxSets: "3", phoneOfferNearestBefore: "60", phoneOfferNearestAfter: "90" };
const offerLine = async (date: string) => said(await follow("add", {}, `p=${ids.guns8}&d=${date}&q=1`)).filter((x) => x !== DELIVERY_SOMEONE_HOME).join(" ");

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

describe("9C item 24: offers during the call", () => {
  it("defaults are today's", async () => {
    const s = (await getSettings()) as Record<string, unknown>;
    expect(phoneOffers(s)).toEqual({ secondDay: true, laserSet: true, secondOne: true, ocean: true, oceanRepeat: "once", laserMaxSets: 3, nearestBefore: 60, nearestAfter: 90, oceanItems: null, takenOrder: "sizes" });
    expect(await offerLine("2027-07-13")).toContain("press 9.");
  });
  it("another laser set off: no key 9 offer; on again: the offer is back", async () => {
    await expect(saveOffersAction(form({ ...ALL_ON, phoneOfferLaserSetOn: "" }))).rejects.toThrow(/Saved/);
    expect(phoneOffers((await getSettings()) as Record<string, unknown>).laserSet).toBe(false);
    expect(await offerLine("2027-07-14")).not.toContain("press 9.");
    await expect(undoOffersAction()).rejects.toThrow(/Undone/);
    expect(await offerLine("2027-07-15")).toContain("press 9.");
  });
  it("most laser sets 1: no offer", async () => {
    await expect(saveOffersAction(form({ ...ALL_ON, phoneOfferLaserMaxSets: "1" }))).rejects.toThrow(/Saved/);
    expect(await offerLine("2027-07-16")).not.toContain("press 9.");
    await expect(saveOffersAction(form(ALL_ON))).rejects.toThrow(/Saved/);
  });
  it("a wrong number saves nothing", async () => {
    await expect(saveOffersAction(form({ ...ALL_ON, phoneOfferLaserMaxSets: "4", phoneOfferOceanOn: "" }))).rejects.toThrow(/from 1 to 3/);
    await expect(saveOffersAction(form({ ...ALL_ON, phoneOfferNearestAfter: "0" }))).rejects.toThrow(/days searched after/);
    await expect(saveOffersAction(form({ ...ALL_ON, phoneOfferOceanRepeat: "twice" }))).rejects.toThrow(/how often/);
    expect(phoneOffers((await getSettings()) as Record<string, unknown>).ocean).toBe(true);
  });
  it("the flow reads every switch: second day, ocean balls (once or every balloon), second paddle boat, nearest days", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toContain("if (!phoneOffers(cal as Record<string, unknown>).secondDay) return null;");
    expect(src).toContain('return o.ocean && (o.oceanRepeat === "every" || !ctx.session?.data.oceanOffered);');
    expect(src.match(/\(await oceanMayOffer\(ctx, (prod|p)\.id\)\)/g)?.length).toBe(2);
    expect(src).toContain('if (kind === "paddle" ? !offers.secondOne : !offers.laserSet) return back(vr, "added-menu");');
    expect(src).toContain("nearestFreeDay(p, date, -1, cal, 1, o.nearestBefore), nearestFreeDay(p, date, 1, cal, 1, o.nearestAfter)");
    expect(phoneOffers({ phoneOfferOceanRepeat: "every", phoneOfferNearestBefore: "7", phoneOfferOceanOn: "false" })).toMatchObject({ oceanRepeat: "every", nearestBefore: 7, ocean: false });
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/offers/actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
    expect(readFileSync("src/app/admin/(app)/phone/offers/page.tsx", "utf8")).toContain("await requireOwner()");
  });
});
