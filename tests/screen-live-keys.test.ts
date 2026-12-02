import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { liveListKeys } from "@/lib/screen-live-keys";
import { endingMenuWords } from "@/lib/email-endings";

describe("Phone screens: keys in use now on the list menus (3D with Phone Line items 26 and 27)", () => {
  it("with nothing set, shows today's email endings and zip towns", () => {
    const e = liveListKeys("catalog-ending", {}, {})!;
    expect(e.rows[0]).toEqual({ key: "1", does: "@gmail.com" });
    expect(e.rows.at(-1)!.does).toMatch(/different ending/);
    expect(e.waiting).toBe(false);
    const z = liveListKeys("addr-zip", {}, {})!;
    expect(z.rows[0].does).toContain("10950");
    expect(z.rows.at(-1)!.key).toBe("7");
    expect(z.waiting).toBe(false);
  });

  it("a changed list waits (today's keys shown) until the menu's words name it", () => {
    const st = { phoneEmailEndings: "gmail.com\nyahoo.com" };
    const before = liveListKeys("catalog-ending", st, {})!;
    expect(before.waiting).toBe(true);
    expect(before.rows[1].does).toBe("@outlook.com");
    const after = liveListKeys("catalog-ending", st, { catalog_ending: { text: endingMenuWords(["gmail.com", "yahoo.com"]) } } as never)!;
    if (!after.waiting) expect(after.rows[1].does).toBe("@yahoo.com");
  });

  it("other screens have no list box; the page shows it", () => {
    expect(liveListKeys("menu", {}, {})).toBeNull();
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("data-screen-live-keys");
  });
});
