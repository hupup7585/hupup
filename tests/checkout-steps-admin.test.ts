import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan 9C item 25 (Abraham, Dec 2, 2026): checkout steps the Owner can switch off (Phone settings). Setup from
   nov25-box56. Box 56 (Abraham, Nov 24, 2026, 21:02): order number, total, the breakdown by rental type, the hold line. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA925", fromNumber: "+18455550925", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Local", feeCents: 3000 }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { readFileSync } from "node:fs";
import { getSettings } from "@/lib/settings";
import { checkoutSteps } from "@/lib/checkout-steps";
import { saveCheckoutStepsAction, undoCheckoutStepsAction } from "@/app/admin/(app)/phone/settings/checkout-actions";
import { reserveItem } from "@/lib/orders";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA925", ...body }, callSid: "CA925", from: "+18455550925" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const P: Record<string, number> = {};
let day = 10;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cat = async (name: string, digit: number) => (await db.insert(schema.categories).values({ name, ivrDigit: digit, sortOrder: digit, active: true }).returning())[0].id;
  const balloons = await cat("Jumping Balloons", 1);
  const laser = await cat("Laser Tag and Inflatable Mazes", 2);
  const paddle = await cat("Paddle Boats", 3);
  const prod = async (key: string, categoryId: number, name: string, priceCents: number) => (P[key] = (await db.insert(schema.products).values({ categoryId, name, priceCents, quantity: 5, active: true }).returning())[0].id);
  await prod("castle", balloons, "Castle Bouncer", 12000);
  await prod("slide", balloons, "Mega Slide", 12000);
  await prod("laser", laser, "Laser Tag Arena", 30000);
  await prod("boat", paddle, "Paddle Boat", 6000);
  await prod("package", paddle, "Paddle Boat with Pool", 9000);
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = { name: "Sara Klein", address: "12 Forest Road, Monroe, NY 10950", house: "12", street: "Forest Road", zip: "10950", town: "Monroe", phone: "+18455550925", smsConsent: "no", termsAccepted: true };
});

async function cart(keys: string[]) {
  const date = `2026-12-${String(day++).padStart(2, "0")}`;
  let orderId: number | null = null;
  for (const k of keys) {
    const r = await reserveItem({ orderId, productId: P[k], qty: 1, eventDate: date, channel: "PHONE", status: "HOLD", callSid: "CA925" });
    if (!r.ok) throw new Error(`no hold for ${k}`);
    orderId = r.orderId;
  }
  h.session.orderId = orderId;
  return orderId!;
}

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const ALL = { phoneCheckoutDirectionsOn: "on", phoneCheckoutBreakdownOn: "on", phoneAddressLookupOn: "on", phoneUnitRequiredOn: "on" };

describe("9C item 25: checkout steps", () => {
  it("defaults are today's: all on", async () => {
    expect(checkoutSteps((await getSettings()) as Record<string, unknown>)).toEqual({ directions: true, breakdown: true, lookup: true, unitRequired: true, smsFirst: false });
    await cart(["laser"]);
    expect(said(await call("finalize"))[1]).toMatch(/^That includes 300 dollars for the laser tag set, /);
    expect(await call("directions")).toContain("directions-choice");
  });
  it("breakdown off: the total only", async () => {
    await expect(saveCheckoutStepsAction(form({ ...ALL, phoneCheckoutBreakdownOn: "" }))).rejects.toThrow(/Saved/);
    await cart(["laser"]);
    const lines = said(await call("finalize"));
    expect(lines.join(" ")).toContain("Your total is");
    expect(lines.join(" ")).not.toContain("That includes");
  });
  it("delivery instructions off: box 34 is skipped, on to the order texts question", async () => {
    await expect(saveCheckoutStepsAction(form({ ...ALL, phoneCheckoutDirectionsOn: "" }))).rejects.toThrow(/Saved/);
    expect(redirect(await call("directions"))).toBe("sms-consent");
  });
  it("Undo steps back one save; all on again", async () => {
    await expect(undoCheckoutStepsAction()).rejects.toThrow(/Undone/);
    const now = checkoutSteps((await getSettings()) as Record<string, unknown>);
    expect(now.directions).toBe(true);
    expect(now.breakdown).toBe(false);
    await expect(saveCheckoutStepsAction(form(ALL))).rejects.toThrow(/Saved/);
    expect(checkoutSteps((await getSettings()) as Record<string, unknown>)).toEqual({ directions: true, breakdown: true, lookup: true, unitRequired: true, smsFirst: false });
  });
  it("audit (item 25, the order of the steps): Box 49 before Box 34 when switched on; star and silence follow the order", async () => {
    await expect(saveCheckoutStepsAction(form({ ...ALL, phoneCheckoutSmsFirst: "on" }))).rejects.toThrow(/Saved/);
    await cart(["laser"]);
    // Box 49 answered (no key): on to Box 34, not the total
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("directions");
    // Box 34, no key: "Almost done!" and the total
    const after = await call("directions-choice", {});
    expect(redirect(after)).toBe("finalize");
    // star on Box 49: the address read-back (the step before it now); star on Box 34 after Box 49 was asked: Box 49
    expect(redirect(await call("sms-consent-answer", { Digits: "*" }))).toBe("addr-readback");
    expect(redirect(await call("directions-choice", { Digits: "*" }))).toBe("sms-consent?n=1");
    // star on the Terms: Box 34, the step right before
    expect(redirect(await call("terms-answer", { Digits: "*" }))).toBe("directions");
    // back to today's order
    await expect(saveCheckoutStepsAction(form(ALL))).rejects.toThrow(/Saved/);
    expect(redirect(await call("sms-consent-answer", {}, "none=1"))).toBe("finalize");
    expect(redirect(await call("directions-choice", {}))).toBe("sms-consent");
    expect(redirect(await call("sms-consent-answer", { Digits: "*" }))).toBe("directions");
  });
  it("the lookup switch is read at every place the lookup starts; box 34 always plays with the Setup offer", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src.match(/await lookupOn\(\)/g)?.length).toBe(3);
    expect(src.match(/directoryLookupOn\(\)/g)?.length).toBe(1); // only inside lookupOn
    expect(src).toContain("if (!setup && !checkoutSteps((await getSettings()) as Record<string, unknown>).directions) return afterDirections(vr, ctx);");
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/checkout-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
