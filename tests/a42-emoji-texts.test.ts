import { describe, expect, it } from "vitest";

/* A42 (Complete Rental System checklist p.24): texts can include emoji. Nothing strips them; the campaign cost
   estimate counts a text with emoji as Unicode (70 characters a part, 67 when split), as the phone company bills it. */
import { readFileSync } from "node:fs";
import { segments } from "@/lib/promo-text";

describe("A42: emoji in texts", () => {
  it("a short text with an emoji is one Unicode part; a long one splits at 67", () => {
    expect(segments("Your bounce house is on the way! 🎉")).toEqual({ chars: 35, segments: 1 });
    expect(segments("🎉".repeat(35))).toEqual({ chars: 70, segments: 1 }); // each emoji counts as two characters
    expect(segments("🎉".repeat(36)).segments).toBe(2);
    expect(segments("a".repeat(160)).segments).toBe(1); // plain text keeps 160 a part
  });

  it("the sending code never strips emoji from a text", () => {
    for (const f of ["src/lib/sms.ts", "src/lib/notify.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/Extended_Pictographic|\\p\{Emoji/u);
    }
  });
});
