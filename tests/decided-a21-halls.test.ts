import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decided item A21 (Dec 1, 2026): halls are Directory entries (the decision); a separate Halls list is a switch, Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { directoryHalls, hallsListOn } from "@/lib/directory-halls";

const ids: Record<string, number> = {};
beforeAll(async () => {
  const add = async (k: string, lastName: string, firstName: string, phone: string | null) => {
    const [r] = await db.insert(schema.directoryEntries).values({ lastName, firstName, phone, house: "1", street: "BAKERTOWN RD", unit: null, town: "Monroe", zip: "10950" }).returning();
    ids[k] = r.id;
  };
  await add("hall2", "Zion Hall", "", null);
  await add("hall1", "Ateres Hall", "", null);
  await add("family", "Gluck", "Mordche", "+18453251413");
  await add("noPhone", "Weiss", "Yoel", null);
});

describe("A21: the Halls list", () => {
  it("Off by default", () => {
    expect(hallsListOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
  });
  it("the phone's rule: entries with no first name and no phone, by name; or exactly the entry numbers listed", async () => {
    expect((await directoryHalls({})).map((h) => h.lastName)).toEqual(["Ateres Hall", "Zion Hall"]);
    expect((await directoryHalls({ lookupHallIds: `${ids.hall2}, ${ids.family}` })).map((h) => h.id)).toEqual([ids.family, ids.hall2]);
  });
  it("shown on the Directory page only while it is on, read only (no forms or actions in it)", () => {
    const page = readFileSync("src/app/admin/(app)/customers/directory/page.tsx", "utf8");
    expect(page).toContain("const halls = dh.hallsListOn(st) ? await dh.directoryHalls(st) : null;");
    const section = page.slice(page.indexOf("data-halls-list"), page.indexOf("</section>", page.indexOf("data-halls-list")));
    expect(section).not.toMatch(/<form|action=/);
  });
});
