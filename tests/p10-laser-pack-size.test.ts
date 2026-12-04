import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* P10 (Abraham, Dec 3, 2026, 9:02-9:14 PM ET): every laser item gets the key 9 offer by its pack size (Admin
   laserPackSizes, blank = from the name). 6 and 4 use the approved key 9 lines; another size keeps "To add another". */
const h = vi.hoisted(() => ({ session: { callSid: "CAp10", fromNumber: "+18455550510", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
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
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp10", ...body }, callSid: "CAp10", from: "+18455550510" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&").replace(/%3A/g, ":");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
let set = 0;
let six = 0;
let p6 = 0;
let p4 = 0;
let p8 = 0;
let day = 10;
const afterAdd = async (p: number) => {
  const d = `2027-02-${day++}`;
  h.session.data = {};
  h.session.orderId = null;
  await call("add", {}, `p=${p}&d=${d}&q=1`);
  return { d, xml: await call("added-second", {}, `p=${p}&d=${d}`) };
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [c] = await db.insert(schema.categories).values({ name: "Laser Tag", ivrDigit: 2, sortOrder: 2, active: true }).returning();
  const ps = await db
    .insert(schema.products)
    .values([
      { categoryId: c.id, name: "Laser Tag Set", priceCents: 15000, quantity: 3, active: true },
      { categoryId: c.id, name: "6 Laser Guns", priceCents: 11000, quantity: 3, active: true },
      { categoryId: c.id, name: "4 Laser Guns", priceCents: 9000, quantity: 3, active: true },
      { categoryId: c.id, name: "Laser Tag Big Set", priceCents: 16000, quantity: 3, active: true },
      { categoryId: c.id, name: "Laser Tag Small Set", priceCents: 8000, quantity: 3, active: true },
      { categoryId: c.id, name: "Laser Tag Party Set", priceCents: 20000, quantity: 3, active: true },
    ])
    .returning();
  [set, six, p6, p4, p8] = [ps[0].id, ps[1].id, ps[3].id, ps[4].id, ps[5].id];
  await saveSetting("laserPackSizes" as never, JSON.stringify({ [p6]: 6, [p4]: 4, [p8]: 8 }) as never);
});
beforeEach(async () => {
  await saveSetting("laserPackSizeOn" as never, true as never);
});

describe("P10: the key 9 offer for every laser item, by pack size", () => {
  it("on by default; the Admin field takes any whole number", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).laserPackSizeOn).toBe(true);
    const rule = configDefs().find((x) => x.key === "laserPackSizes")!.rule!;
    expect(rule('{"12": 6, "13": 8}')).toBeNull();
    expect(rule('{"12": "six"}')).not.toBeNull();
  });
  it("pack size 6 without the number in the name: the six-pack key 9 line", async () => {
    const { d, xml } = await afterAdd(p6);
    expect(redirect(xml)).toBe(`added-menu?z=${d}:6`);
    const menu = said(await call("added-menu", {}, `z=${d}:6`)).join(" ");
    expect(menu).toContain("six-pack");
    expect(menu).not.toContain("To add another");
  });
  it("pack size 4 without the number in the name: the four-pack key 9 line", async () => {
    const { d, xml } = await afterAdd(p4);
    expect(redirect(xml)).toBe(`added-menu?z=${d}:4`);
    expect(said(await call("added-menu", {}, `z=${d}:4`)).join(" ")).toContain("four-pack");
  });
  it("named with the number (6 Laser Guns): the key 9 line, as before", async () => {
    const { d, xml } = await afterAdd(six);
    expect(redirect(xml)).toBe(`added-menu?z=${d}:6`);
  });
  it("another pack size (8): \"To add another, press 1.\" until its own lines are approved", async () => {
    const { xml } = await afterAdd(p8);
    expect(said(xml).join(" ")).toContain("To add another, press 1.");
  });
  it("a laser item with no size anywhere gets the key 9 offer; never the old press-1 line", async () => {
    const { d, xml } = await afterAdd(set);
    expect(redirect(xml)).toBe(`added-menu?z=${d}:6`);
    expect(said(xml).join(" ")).not.toContain("To add another");
  });
  it("switch off: the name rule as before (the set with no number hears the old line)", async () => {
    await saveSetting("laserPackSizeOn" as never, false as never);
    expect(said((await afterAdd(set)).xml).join(" ")).toContain("To add another");
  });
});
