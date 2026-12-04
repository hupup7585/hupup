import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The street step (Abraham, Nov 24, 2026, final): after the house number, unit and zip, "To search for the street name by
 * voice, press 1. To search it with your keypad, press 2." The search uses the street list of the zip entered.
 * In-memory database; the map lookup is a stand-in.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp20", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  quote: { ok: true, zone: "Local", feeCents: 1000, kind: "local" } as Record<string, unknown>,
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => h.quote }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { closestStreet, spokenStreet, streetsByPrefix, streetsForZip } from "@/lib/street-search";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp20", ...body }, callSid: "CAp20", from: "+18455550199" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (r.ok) h.session.orderId = r.orderId;
  // Highland Mills (10930): the street list of that zip comes from the directory
  const row = (street: string) => ({ lastName: "Test", house: "1", street, town: "Highland Mills", zip: "10930" });
  await db.insert(schema.directoryEntries).values([row("SMITH CLOVE RD"), row("SMITH ST"), row("SMITHFIELD CT"), row("OAKWOOD TER"), row("PINE HILL RD"), row("PINE HILL RD")]);
});
beforeEach(() => {
  h.session.data = { name: "Sara Klein", house: "12", unit: "3", zip: "10930" };
  h.quote = { ok: true, zone: "Local", feeCents: 1000, kind: "local" };
  delete process.env.VERCEL_ENV;
});

void PROMPTS; void closestStreet; void spokenStreet; void streetsByPrefix; void streetsForZip;

/* P20 (Abraham, Dec 3, 2026, 11:57 to 11:58 PM ET, approved, exact): the street keypad search, Hark's Puck pieces. */
const OAKW = "666255*9"; // o a k w
const SMIT = "77776444" + "8"; // s m i t
const BBBB = "22*22*22*22"; // b b b b

describe("P20: street search by keypad", () => {
  it("on by default; the approved start line plays (never the old draft)", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).streetSearchP20).toBe(true);
    process.env.VERCEL_ENV = "production";
    const xml = await call("addr-street-keys");
    expect(said(xml).join(" ")).toContain("Please enter the first four letters of the street name, then press pound.");
  });
  it("4 letters + pound, 1 match: straight to that street", async () => {
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("addr-street-typed", { Digits: OAKW, FinishedOnKey: "#" }))).toBe("addr-street-rb?m=k");
    expect(h.session.data.heard).toBe("Oakwood Terrace");
  });
  it("3 matches: one row per street: For, the street name, press one to three", async () => {
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("addr-street-typed", { Digits: SMIT, FinishedOnKey: "#" }))).toBe("addr-street-pick");
    const words = said(await call("addr-street-pick")).join(" | ");
    expect(words).toContain("For | Smith Clove Road | press one.");
    expect(words).toContain("For | Smith Street | press two.");
    expect(words).toContain("For | Smithfield Court | press three.");
    expect(redirect(await call("addr-street-pick-choice", { Digits: "2" }))).toBe("addr-street-rb?m=k");
    expect(h.session.data.heard).toBe("Smith Street");
  });
  it("0 matches: the approved none line; 1 = letters again, 2 = by voice", async () => {
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("addr-street-typed", { Digits: BBBB, FinishedOnKey: "#" }))).toBe("addr-street-none");
    expect(said(await call("addr-street-none")).join(" ")).toContain("We could not find a street that starts with those letters. To try again, press 1. To search by voice, press 2.");
    expect(redirect(await call("addr-street-none-choice", { Digits: "1" }))).toBe("addr-street-keys");
    expect(redirect(await call("addr-street-none-choice", { Digits: "2" }))).toBe("ask?f=street");
  });
  it("star goes back: from the letters to the street menu, from the list to the letters", async () => {
    expect(redirect(await call("addr-street-typed", { Digits: "*" }))).toBe("addr-street");
    expect(redirect(await call("addr-street-pick-choice", { Digits: "*" }))).toBe("addr-street-keys");
    expect(redirect(await call("addr-street-none-choice", { Digits: "*" }))).toBe("addr-street");
  });
  it("more than nine streets: the letters are asked for again (the approved start line)", async () => {
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.directoryEntries).values(Array.from({ length: 10 }, (_, i) => ({ lastName: "T", house: "1", street: `PARK ${"ABCDEFGHIJ"[i]} RD`, town: "Monroe", zip: "10931" })));
    h.session.data = { ...h.session.data, zip: "10931" };
    expect(redirect(await call("addr-street-typed", { Digits: "7*2*777*55", FinishedOnKey: "#" }))).toBe("addr-street-keys"); // p a r k
  });
  it("more than nine streets (phone audit, Dec 4, 2026): a fifth letter narrows the list; the rounds count as address tries", async () => {
    h.session.data = { ...h.session.data, zip: "10931" };
    expect(redirect(await call("addr-street-typed", { Digits: "7*2*777*55*2", FinishedOnKey: "#" }))).toBe("addr-street-rb?m=k"); // p a r k a: Park A Rd
    h.session.data = { ...h.session.data, zip: "10931", addrFails: 4 }; // the fifth try in a row (Admin addressTriesBeforeMenu, 5)
    expect(redirect(await call("addr-street-typed", { Digits: "7*2*777*55", FinishedOnKey: "#" }))).not.toBe("addr-street-keys");
  });
  it("switch off: the draft lines as before", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("streetSearchP20" as never, false as never);
    process.env.VERCEL_ENV = "production";
    expect(said(await call("addr-street-keys")).join(" ")).not.toContain("first four letters");
    await saveSetting("streetSearchP20" as never, true as never);
  });
  it("the slots Hark uploads to", () => {
    const k = Object.keys(PROMPTS);
    for (const s of ["street_search_start", "street_row_for", "street_search_none_found", ...Array.from({ length: 9 }, (_, i) => `street_row_press_${i + 1}`)]) expect(k).toContain(s);
  });
});
