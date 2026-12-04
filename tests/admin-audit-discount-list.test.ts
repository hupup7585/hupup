import { describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): the Discounts list buttons (item 50) had no test: add, edit, turn on or off, combine,
   move, remove and undo, each logged; a bad entry or a missing one changes nothing. Undo never worked here: the list is
   kept as a list and its history as text, so Undo always said the setting had changed since (fixed in page-undo). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));

import { like } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { parseOffers } from "@/lib/custom-offers";
import { listCommand, saveListEntry, undoList, type ListPage } from "@/lib/offer-list-admin";

const P: ListPage = { key: "discountRules", path: "/admin/discounts", page: "Discounts page", keys: ["discountRules"] };
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const list = async () => parseOffers((await getSettings()).discountRules);
const names = async () => (await list()).map((o) => `${o.name}${o.on ? "" : " (off)"}${o.combine ? " +" : ""}`);

describe("Admin deep audit: the Discounts list", () => {
  it("adds two entries (off unless ticked); a bad entry changes nothing", async () => {
    await expect(saveListEntry(P, form({ name: "Spring", type: "percent", value: "10", on: "on" }), 1)).rejects.toThrow("Spring added.");
    await expect(saveListEntry(P, form({ name: "Schools", type: "dollar", value: "25" }), 1)).rejects.toThrow("Schools added (off: turn it on when ready).");
    await expect(saveListEntry(P, form({ name: "", type: "percent", value: "x" }), 1)).rejects.toThrow(/Not saved: Give the offer a name/);
    expect(await names()).toEqual(["Spring", "Schools (off)"]);
  });
  it("edits by id; an id no longer on the list changes nothing", async () => {
    const [s] = await list();
    await expect(saveListEntry(P, form({ id: s.id, name: "Spring Sale", type: "percent", value: "15", on: "on" }), 1)).rejects.toThrow("Spring Sale saved.");
    await expect(saveListEntry(P, form({ id: "gone", name: "X", type: "percent", value: "1" }), 1)).rejects.toThrow("no longer on the list");
    expect((await list())[0]).toMatchObject({ name: "Spring Sale", value: 15 });
  });
  it("turn on or off, combine, move, and the ends of the list", async () => {
    const [a, b] = await list();
    await expect(listCommand(P, form({ id: b.id, cmd: "toggle" }), 1)).rejects.toThrow("Schools is on.");
    await expect(listCommand(P, form({ id: a.id, cmd: "combine" }), 1)).rejects.toThrow("adds on top of other discounts");
    await expect(listCommand(P, form({ id: a.id, cmd: "up" }), 1)).rejects.toThrow("already at that end");
    await expect(listCommand(P, form({ id: b.id, cmd: "up" }), 1)).rejects.toThrow("Schools moved up.");
    expect(await names()).toEqual(["Schools", "Spring Sale +"]);
    await expect(listCommand(P, form({ id: a.id, cmd: "explode" }), 1)).rejects.toThrow("Unknown change");
  });
  it("remove, then undo brings it back; every change is in Activity", async () => {
    const [, b] = await list();
    await expect(listCommand(P, form({ id: b.id, cmd: "remove" }), 1)).rejects.toThrow("Spring Sale removed.");
    expect(await names()).toEqual(["Schools"]);
    await expect(undoList(P, 1)).rejects.toThrow("The last change on this page was undone.");
    expect(await names()).toEqual(["Schools", "Spring Sale +"]);
    const log = await db.select().from(schema.auditLog).where(like(schema.auditLog.action, "settings.discountRules%"));
    expect(log.length).toBe(8); // 2 adds, 1 edit, 3 commands that changed something (on, combine, move), 1 remove, 1 undo
  });
});

describe("sameSettingValue (both Undo buttons, Settings History approve and roll back)", () => {
  it("a list matches its text, however spaced; numbers and true match their text; a real change does not", async () => {
    const { sameSettingValue } = await import("@/lib/settings");
    expect(sameSettingValue([{ a: 1 }], '[{"a":1}]')).toBe(true);
    expect(sameSettingValue('[{"a":1}]', '[\n  { "a": 1 }\n]')).toBe(true);
    expect(sameSettingValue(5, "5")).toBe(true);
    expect(sameSettingValue(true, "true")).toBe(true);
    expect(sameSettingValue(null, undefined)).toBe(true);
    expect(sameSettingValue([{ a: 1 }], '[{"a":2}]')).toBe(false);
    expect(sameSettingValue("Monroe", "Monroe ")).toBe(false);
    expect(sameSettingValue({ a: 1 }, "[object Object]")).toBe(false);
  });
});
