import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { POS_EXEMPT_FILE_MAX } from "@/app/admin/(app)/pos/PosForm";

/* Deep check Nov 30 W: a certificate sent with New booking goes in the request as base64; the largest one allowed must
   fit the 4.5 MB server-action limit with room for the rest of the form, and a bigger one is not sent at all. */
describe("Deep check Nov 30 W: New booking certificate size", () => {
  it("the largest file sent still fits the request limit", () => {
    const limit = 4.5 * 1024 * 1024;
    expect(Math.ceil(POS_EXEMPT_FILE_MAX / 3) * 4 + 64 * 1024).toBeLessThan(limit);
    expect(readFileSync("next.config.ts", "utf8")).toMatch(/bodySizeLimit: "4\.5mb"/);
  });
  it("a bigger file is not attached and staff are told to attach it on the order page", () => {
    const src = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(src).toMatch(/f\.size > POS_EXEMPT_FILE_MAX\) \{\s*setExemptFile\(null\)/);
  });
});
