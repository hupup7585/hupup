import { describe, expect, it } from "vitest";
import { scanAdmin } from "../scripts/admin-a11y-scan";

/*
 * O67 (Phase 1): Admin accessibility. Every image has alt text (0 findings), and the number of drop-downs and text boxes
 * without a readable label may only go down (50 after the Dec 3, 2026 06:46 merge, owned by several sections; list them with
 * `npx tsx scripts/admin-a11y-scan.ts`). Lower BASELINE when some are fixed.
 */
const BASELINE = 28; // 43 on Dec 3, 2026 at first; 50 after the 06:46 merge (Books screens added 7); 54 after Admin 1c0ab10f (08:46 batch); 57 after Website 04789273 (08:46 batch); 29 after Admin labelled 28 fields (Dec 3; account settings left for its removal)

describe("O67 Admin accessibility", () => {
  const found = scanAdmin();
  it("every Admin image has alt text", () => {
    expect(found.filter((x) => x.what === "img")).toEqual([]);
  });
  it("no new drop-down or text box without a label", () => {
    const unlabeled = found.filter((x) => x.what !== "img");
    expect(unlabeled.length, unlabeled.map((x) => `${x.file}:${x.line}`).join("\n")).toBeLessThanOrEqual(BASELINE);
  });
});
