import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check AD-11 (repo Admin 4): Item types vs names. (a) default: New booking and stock follow the types, the phone
   and prices still by name, with the note shown; (b) the Owner can lock editing until every section reads them. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<Record<string, unknown>>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { saveTypeListAction, saveItemTypesAction, undoItemTypesAction } from "@/app/admin/(app)/catalog/types/actions";
import { TYPES_LOCKED } from "@/lib/item-types-lock";

describe("AD-11: Item types lock", () => {
  it("(a) default unlocked: saving works, the by-name note is on the page", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).itemTypesLocked).toBe(false);
    expect((await saveTypeListAction([], "Water slide")).ok).toBe(true);
    expect(readFileSync("src/app/admin/(app)/catalog/types/page.tsx", "utf8")).toContain("the phone line and the prices still work it out from the names");
  });
  it("(b) locked: save, list save and undo are refused with the note; the page shows it", async () => {
    await saveSetting("itemTypesLocked", "true" as never, null);
    expect(await saveTypeListAction([], "Another")).toEqual({ ok: false, message: TYPES_LOCKED });
    expect(await saveItemTypesAction(new FormData())).toEqual({ ok: false, message: TYPES_LOCKED });
    expect(await undoItemTypesAction()).toEqual({ ok: false, message: TYPES_LOCKED });
    expect(readFileSync("src/app/admin/(app)/catalog/types/page.tsx", "utf8")).toContain("data-types-locked");
  });
});
