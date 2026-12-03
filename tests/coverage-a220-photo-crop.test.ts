import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { cropBox, cropShape } from "@/lib/photo-crop";

/* Coverage A220 (photo crop): Admin catalogPhotoCrop, "off" = today (kept as uploaded); free, in the Owner's browser. */
describe("A220 photo crop", () => {
  it("off by default; only the listed shapes", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).catalogPhotoCrop).toBe("off");
    expect(configDef("catalogPhotoCrop")?.choices).toEqual(["off", "4:3", "1:1", "16:9"]);
    expect([cropShape("1:1"), cropShape("2:1"), cropShape(undefined)]).toEqual(["1:1", "off", "off"]);
  });
  it("cuts the middle in the shape", () => {
    expect(cropBox(4000, 3000, "off")).toBeNull();
    expect(cropBox(4000, 3000, "4:3")).toBeNull(); // already that shape
    expect(cropBox(4000, 3000, "1:1")).toEqual([500, 0, 3000, 3000]);
    expect(cropBox(3000, 4000, "1:1")).toEqual([0, 500, 3000, 3000]);
    expect(cropBox(1600, 1600, "16:9")).toEqual([0, 350, 1600, 900]);
    expect(cropBox(1920, 1080, "4:3")).toEqual([240, 0, 1440, 1080]);
    expect(cropBox(0, 10, "1:1")).toBeNull();
  });
  it("the upload uses it for items and categories, never for text-only photos", () => {
    const u = readFileSync("src/app/admin/(app)/catalog/PhotoUpload.tsx", "utf8");
    expect(u).toContain('shrink(f, kind === "text" ? "off" : crop)');
    expect(readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8").match(/crop=\{cropShape\(/g)).toHaveLength(2);
  });
});
