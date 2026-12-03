import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-12-9 (approved Dec 3, 2026), migration 0173: a type on each delivery photo (photoTypesOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Put: async () => undefined, r2Used: async () => 0 }));

import { SETTING_DEFAULTS } from "@/lib/settings";
import { PHOTO_TYPES, photoTypeOf, saveDeliveryPhoto } from "@/lib/delivery-photos";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("CR-12-9 photo type", () => {
  it("Off by default; only the four types are kept", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).photoTypesOn).toBe(false);
    expect(Object.keys(PHOTO_TYPES)).toEqual(["setup", "condition", "damage", "other"]);
    expect(photoTypeOf("damage")).toBe("damage");
    expect(photoTypeOf("constructor")).toBeNull();
    expect(photoTypeOf("<x>")).toBeNull();
  });
  it("a photo keeps its type; without one it stays empty", async () => {
    expect((await saveDeliveryPhoto(1, "pickup", JPEG, { userId: null, name: null }, "damage")).photoType).toBe("damage");
    expect((await saveDeliveryPhoto(1, "pickup", JPEG, { userId: null, name: null })).photoType).toBeNull();
  });
  it("the upload reads the type only while the switch is on; the stop shows it", () => {
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    expect(act).toMatch(/photoTypesOn === true/);
    expect(act).toMatch(/typesOn \? photoTypeOf\(form\.get\("photoType"\)\) : null/);
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toMatch(/data-photo-type-label/);
  });
});
