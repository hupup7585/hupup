import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: { callSid: "CAsame", fromNumber: "+18455550301", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  from: "+18455550301",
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Local", feeCents: 1000, kind: "local" }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { matchDirectoryAddress } from "@/lib/directory";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

/* PH-29 (Dec 2, 2026): two households at the same address and unit (no match today, ask, or the newest), and when the
   unit is asked at a house the Directory knows (today, never where an entry has no unit, or only with 2+ units). */
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAsame", ...body }, callSid: "CAsame", from: "+18455550999" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const approve = () => ((globalThis as { __ov?: object }).__ov = { dir_same_none: { text: "If none of these is you, press {key}.", approvedAt: new Date() } });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.VERCEL_ENV = "preview";
  const row = (lastName: string, firstName: string, house: string, street: string, unit: string | null, createdAt: Date) => ({ lastName, firstName, house, street, unit, town: "Monroe", zip: "10950", phone: null, createdAt });
  await db.insert(schema.directoryEntries).values([
    row("Older", "Chaim", "20", "BAKERTOWN RD", "1", new Date("2026-01-01")),
    row("Newer", "Dovid", "20", "BAKERTOWN RD", "1", new Date("2026-11-01")),
    row("Mixed", "Avi", "30", "MOUNTAIN RD", null, new Date("2026-01-01")),
    row("Mixed2", "Beri", "30", "MOUNTAIN RD", "2", new Date("2026-01-01")),
    row("Multi", "Ari", "40", "SCHUNNEMUNK RD", null, new Date("2026-01-01")),
    row("Multi2", "Ber", "40", "SCHUNNEMUNK RD", "1", new Date("2026-01-01")),
    row("Multi3", "Gad", "40", "SCHUNNEMUNK RD", "2", new Date("2026-01-01")),
  ]);
});
beforeEach(() => {
  h.session.data = {};
  (globalThis as { __ov?: object }).__ov = {};
});

describe("PH-29: two households at the same address and unit", () => {
  it("(a) today: no match, the caller's own name", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).dirSameAddress).toBe("none");
    expect(await matchDirectoryAddress({ house: "20", street: "Bakertown Road", unit: "1", zip: "10950" })).toBeNull();
    h.session.data = { name: "Sara", house: "20", street: "Bakertown Road", unit: "1", zip: "10950" };
    expect(redirect(await call("addr-check"))).toBe("addr-readback");
    expect(h.session.data.name).toBe("Sara");
  });
  it("(c) newest: the entry added last", async () => {
    expect((await matchDirectoryAddress({ house: "20", street: "Bakertown Road", unit: "1", zip: "10950", same: "newest" }))?.lastName).toBe("Newer");
    await saveSetting("dirSameAddress" as never, "newest" as never);
    h.session.data = { name: "Sara", house: "20", street: "Bakertown Road", unit: "1", zip: "10950" };
    await call("addr-check");
    expect(h.session.data).toMatchObject({ name: "Newer, Dovid", nameFromDirectory: true });
  });
  it("(b) ask: works as today until its last line is approved; then each name with a key and none of these", async () => {
    await saveSetting("dirSameAddress" as never, "ask" as never);
    h.session.data = { name: "Sara", house: "20", street: "Bakertown Road", unit: "1", zip: "10950" };
    expect(redirect(await call("addr-check"))).toBe("addr-readback");
    expect(h.session.data.name).toBe("Sara");
    approve();
    h.session.data = { name: "Sara", house: "20", street: "Bakertown Road", unit: "1", zip: "10950" };
    expect(redirect(await call("addr-check"))).toBe("dir-same");
    const x = await call("dir-same");
    expect(x).toMatch(/Newer, Dovid,[\s\S]*press 1\.[\s\S]*Older, Chaim,[\s\S]*press 2\.[\s\S]*If none of these is you, press 3\./);
    expect(redirect(await call("dir-same-choice", { Digits: "2" }, "n=2"))).toBe("addr-readback");
    expect(h.session.data).toMatchObject({ name: "Older, Chaim", nameFromDirectory: true, callerName: "Sara" });
    h.session.data = { name: "Sara", house: "20", street: "Bakertown Road", unit: "1", zip: "10950" };
    await call("addr-check");
    expect(redirect(await call("dir-same-choice", { Digits: "3" }, "n=2"))).toBe("addr-readback");
    expect(h.session.data.name).toBe("Sara");
    expect(h.session.data.nameFromDirectory).toBeUndefined();
    expect(await call("dir-same-choice", { Digits: "7" }, "n=2")).toContain("not a valid selection");
    await saveSetting("dirSameAddress" as never, "none" as never);
  });
});

describe("PH-29: the unit question at a house in the Directory", () => {
  const at = (house: string, street: string) => ({ house, street, zip: "10950" });
  it("(a) today: a house with some entries without a unit gets the unit question", async () => {
    h.session.data = at("30", "Mountain Road");
    expect(await call("addr-unit-ask")).toContain("addr-unit-ask-choice");
  });
  it("(b) never: no unit question where an entry has no unit", async () => {
    await saveSetting("dirUnitAsk" as never, "never" as never);
    h.session.data = at("30", "Mountain Road");
    expect(redirect(await call("addr-unit-ask"))).toBe("addr-check");
    // star on the read-back goes to the street (the unit question was skipped)
    h.session.data = at("30", "Mountain Road");
    expect(redirect(await call("addr-readback-choice", { Digits: "*" }))).toBe("addr-street");
  });
  it("(c) multi: asked only with two or more units listed", async () => {
    await saveSetting("dirUnitAsk" as never, "multi" as never);
    h.session.data = at("30", "Mountain Road"); // one unit listed
    expect(redirect(await call("addr-unit-ask"))).toBe("addr-check");
    h.session.data = at("40", "Schunnemunk Road"); // two units listed
    expect(await call("addr-unit-ask")).toContain("addr-unit-ask-choice");
    // a house not in the Directory is asked as today
    h.session.data = at("99", "Mountain Road");
    expect(await call("addr-unit-ask")).toContain("addr-unit-ask-choice");
    await saveSetting("dirUnitAsk" as never, "today" as never);
  });
});
