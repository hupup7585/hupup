import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { nameOf, setSlotName, slotNameOverrides } from "@/lib/slot-names";

describe("new plan 3F items 3 and 5: rename any recording slot (the name Admin shows)", () => {
  it("nothing is renamed until the Owner renames a slot", async () => {
    expect(await slotNameOverrides()).toEqual({});
    expect(nameOf("not_valid", "Not valid", {})).toBe("Not valid");
  });

  it("a rename is stored and shown; the code name stays", async () => {
    const r = await setSlotName("not_valid", "  Wrong key  line ", 1);
    expect(r.ok).toBe(true);
    expect(r.before).toBeNull();
    const names = await slotNameOverrides();
    expect(names).toEqual({ not_valid: "Wrong key line" });
    expect(nameOf("not_valid", "Not valid", names)).toBe("Wrong key line");
  });

  it("an empty name puts the built name back, and reports the name before (for Undo)", async () => {
    const r = await setSlotName("not_valid", "", 1);
    expect(r.ok).toBe(true);
    expect(r.before).toBe("Wrong key line");
    expect(await slotNameOverrides()).toEqual({});
  });

  it("refuses names that are too long and unknown key shapes", async () => {
    expect((await setSlotName("not_valid", "x".repeat(121), 1)).ok).toBe(false);
    expect((await setSlotName("bad key!", "A", 1)).ok).toBe(false);
  });

  it("the rename action is Owner only and logged; both pages show the Owner's names", () => {
    const a = readFileSync("src/app/admin/(app)/phone/prompts/slots/actions.ts", "utf8");
    const fn = a.slice(a.indexOf("export async function renameSlotAction"), a.indexOf("export async function deleteSlotAction"));
    expect(fn).toContain("await requireOwner()");
    expect(fn).toContain('action: "recording_slot.renamed"');
    expect(fn).toContain("setSlotName");
    expect(readFileSync("src/app/admin/(app)/phone/library/page.tsx", "utf8")).toContain("slotNameOverrides");
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/page.tsx", "utf8")).toContain("slotNameOverrides");
  });
});

describe("new plan 3F item 6: a new slot's extension and screen", () => {
  it("Where It Plays suggests every screen as extension › screen", async () => {
    const form = readFileSync("src/app/admin/(app)/phone/prompts/slots/AddSlotForm.tsx", "utf8");
    expect(form).toContain('list="slot-places"');
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/page.tsx", "utf8")).toContain("<AddSlotForm places={places}");
    const { screensInCallerOrder } = await import("@/lib/ivr/screen-order");
    expect(screensInCallerOrder().flatMap(([, ids]) => ids).length).toBeGreaterThan(50);
  });
});
