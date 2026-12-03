import { describe, expect, it, vi } from "vitest";

/* New plan difference 6 (Dec 3, 2026): partner access with keys, built as a switch, Off (today: nobody outside reads data). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { GET } from "@/app/api/v1/availability/route";
import { checkPartners, parsePartners, partnerAllowed, partnerFor, partnerLimitFrom } from "@/lib/partner-api";

const KEY = "abcdefghijklmnopqrstuvwx12";
const ask = (q: string, key?: string) => GET(new Request(`https://x.test/api/v1/availability?${q}`, { headers: key ? { "x-api-key": key } : {} }));
const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

describe("partner access", () => {
  it("Off by default; the settings are editable in Admin (not hidden as secrets)", async () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect(d.siteApiPartnersOn).toBe(false);
    expect(d.siteApiPartners).toBe("");
    expect(d.siteApiPartnerPerHour).toBe("120");
    for (const k of ["siteApiPartnersOn", "siteApiPartners", "siteApiPartnerPerHour"]) expect(configDef(k)?.mode).toBe("edit");
    const r = await ask(`item=1&date=${ahead(5)}`, KEY);
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "not available" });
  });
  it("partner list: checked and parsed", () => {
    expect(checkPartners("")).toBeNull();
    expect(checkPartners(`Planner | ${KEY}`)).toBeNull();
    expect(checkPartners("Planner | short")).toMatch(/24 to 100/);
    expect(checkPartners("no bar here")).toMatch(/partner name \| key/);
    expect(checkPartners(`A | ${KEY}\nB | ${KEY}`)).toMatch(/same key/);
    expect(parsePartners(`Planner | ${KEY}\nBad | short`)).toEqual([{ name: "Planner", key: KEY }]);
  });
  it("a key is accepted only when the switch is on and it is on the list", () => {
    const s = { siteApiPartnersOn: true, siteApiPartners: `Planner | ${KEY}` };
    expect(partnerFor(s, KEY)?.name).toBe("Planner");
    expect(partnerFor(s, KEY + "x")).toBeNull();
    expect(partnerFor(s, null)).toBeNull();
    expect(partnerFor({ ...s, siteApiPartnersOn: false }, KEY)).toBeNull();
  });
  it("hourly limit per key", () => {
    expect(partnerLimitFrom({})).toBe(120);
    expect(partnerLimitFrom({ siteApiPartnerPerHour: "0" })).toBe(120);
    const at = new Date("2026-12-10T15:00:00Z");
    expect(partnerAllowed("k-limit", 2, at)).toBe(true);
    expect(partnerAllowed("k-limit", 2, at)).toBe(true);
    expect(partnerAllowed("k-limit", 2, at)).toBe(false);
    expect(partnerAllowed("k-limit", 2, new Date(at.getTime() + 3_600_000))).toBe(true);
  });
  it("On: wrong key 401, bad input 400, unknown item 404, else only free or booked", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1, active: true, sortOrder: 1 }).returning();
    const [old] = await db.insert(schema.products).values({ categoryId: c.id, name: "Old", priceCents: 1000, quantity: 1, active: false, sortOrder: 2 }).returning();
    await saveSetting("siteApiPartnersOn" as never, true as never);
    await saveSetting("siteApiPartners" as never, `Planner | ${KEY}` as never);
    expect((await ask(`item=${p.id}&date=${ahead(5)}`)).status).toBe(401);
    expect((await ask(`item=${p.id}&date=${ahead(5)}`, "wrongwrongwrongwrongwrongwrong")).status).toBe(401);
    expect((await ask(`item=abc&date=${ahead(5)}`, KEY)).status).toBe(400);
    expect((await ask(`item=${p.id}&date=2020-01-01`, KEY)).status).toBe(400);
    expect((await ask(`item=${old.id}&date=${ahead(5)}`, KEY)).status).toBe(404);
    const r = await ask(`item=${p.id}&date=${ahead(5)}`, KEY);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(Object.keys(body).sort()).toEqual(["date", "item", "status", "version"]);
    expect(["free", "booked"]).toContain(body.status);
  });
});
