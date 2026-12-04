import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* PH-05 (Dec 2, 2026): a laser tag item whose name gives no gun count. Admin "laserOfferMode", default "name". */
const h = vi.hoisted(() => ({ session: { callSid: "CAph05", fromNumber: "+18455550505", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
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
import { handleVoice, laserOfferChoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAph05", ...body }, callSid: "CAph05", from: "+18455550505" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&").replace(/%3A/g, ":");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
let set = 0;
let six = 0;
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
    ])
    .returning();
  [set, six] = [ps[0].id, ps[1].id];
});
beforeEach(async () => {
  await saveSetting("laserOfferMode" as never, "name" as never);
  await saveSetting("laserOfferPerItem" as never, "{}" as never);
  await saveSetting("laserPackSizeOn" as never, false as never); // P10 (Dec 3, 2026) off: these modes as before it
});

describe("PH-05: laser add-on offer for a set with no gun count", () => {
  it("default (name): the old another line for 'Laser Tag Set' (today)", async () => {
    const { xml } = await afterAdd(set);
    expect(said(xml).join(" ")).toContain("To add another");
  });
  it("item_type: the key 9 offer instead (the free size, six first)", async () => {
    await saveSetting("laserOfferMode" as never, "item_type" as never);
    const { d, xml } = await afterAdd(set);
    expect(redirect(xml)).toBe(`added-menu?z=${d}:6`);
    const menu = said(await call("added-menu", {}, `z=${d}:6`)).join(" ");
    expect(menu).toContain("press 9");
    expect(menu).not.toContain("To add another");
  });
  it("6 laser guns: unchanged in every mode", async () => {
    for (const m of ["name", "item_type", "per_item", "warn"]) {
      await saveSetting("laserOfferMode" as never, m as never);
      const { d, xml } = await afterAdd(six);
      expect(redirect(xml)).toBe(`added-menu?z=${d}:6`);
    }
  });
  it("per_item: key9, another or none per item; not listed = today", async () => {
    await saveSetting("laserOfferMode" as never, "per_item" as never);
    expect(said((await afterAdd(set)).xml).join(" ")).toContain("To add another"); // not listed
    await saveSetting("laserOfferPerItem" as never, JSON.stringify({ [set]: "none" }) as never);
    expect(redirect((await afterAdd(set)).xml)).toBe("added-menu");
    await saveSetting("laserOfferPerItem" as never, JSON.stringify({ [set]: "key9" }) as never);
    const r = await afterAdd(set);
    expect(redirect(r.xml)).toBe(`added-menu?z=${r.d}:6`);
    expect(laserOfferChoice({ laserOfferMode: "per_item", laserOfferPerItem: "{bad" }, set)).toBe("today");
  });
  it("the per-item list is checked when saved", () => {
    const rule = configDefs().find((x) => x.key === "laserOfferPerItem")!.rule!;
    expect(rule('{"12": "key9", "13": "none"}')).toBeNull();
    expect(rule('{"12": "maybe"}')).toMatch(/key9, another or none/);
    expect(rule("[1]")).not.toBeNull();
  });
  it("warn: System status lists the item; other modes show nothing", async () => {
    const { laserNamesTile } = await import("@/lib/phone-health");
    expect(await laserNamesTile()).toBeNull();
    await saveSetting("laserOfferMode" as never, "warn" as never);
    const t = await laserNamesTile();
    expect(t?.state).toBe("red");
    expect(t?.detail).toContain("Laser Tag Set");
    expect(t?.detail).not.toContain("6 Laser Guns");
  });
});
