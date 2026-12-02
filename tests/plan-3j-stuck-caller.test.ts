import { describe, expect, it } from "vitest";
import { MENU_COMBOS } from "@/lib/ivr/prompts";
import { EMPTY_EDITOR, defaultLayout, type Editor, type KeyDef } from "@/lib/ivr/menu-editor";
import { stuckProblems } from "@/lib/screen-stuck";

/* New plan 3J item 3 (Abraham, Dec 2, 2026): Admin warns before a change that would leave a caller stuck, and Make
   Live refuses it. */
const menuId = Object.keys(MENU_COMBOS).find((k) => defaultLayout(k).length > 1)!;

describe("Stuck-caller checks", () => {
  it("nothing saved: no problems (today's phone line)", () => {
    expect(stuckProblems(EMPTY_EDITOR)).toEqual([]);
  });

  it("a menu with every line turned off would play silence", () => {
    const e: Editor = { ...EMPTY_EDITOR, layouts: { [menuId]: defaultLayout(menuId).map((l) => ({ ...l, on: false })) } };
    const p = stuckProblems(e);
    expect(p).toHaveLength(1);
    expect(p[0].screen).toBe(menuId);
    expect(p[0].problem).toMatch(/silence/);
  });

  it("a menu with one line still on is fine", () => {
    const lines = defaultLayout(menuId).map((l, i) => ({ ...l, on: i === 0 }));
    expect(stuckProblems({ ...EMPTY_EDITOR, layouts: { [menuId]: lines } })).toEqual([]);
  });

  it("a main menu where every key only plays lines or goes back has no way out", () => {
    const keys: KeyDef[] = "0123456789".split("").map((d) => ({ key: d, on: true, action: d === "0" ? { type: "back" } : { type: "play", lines: ["book_back"] } }));
    const p = stuckProblems({ ...EMPTY_EDITOR, keys: { menu: keys } });
    expect(p.map((x) => x.screen)).toEqual(["menu"]);
    expect(p[0].problem).toMatch(/never book/);
    // one real way out is enough
    keys[1] = { key: "1", on: true, action: { type: "ring", ext: keys[1].key } };
    expect(stuckProblems({ ...EMPTY_EDITOR, keys: { menu: keys } })).toEqual([]);
  });

  it("a key that plays nothing and comes straight back is a loop", () => {
    const p = stuckProblems({ ...EMPTY_EDITOR, keys: { cart: [{ key: "7", on: true, action: { type: "play", lines: [] } }] } });
    expect(p[0].problem).toMatch(/loop/);
  });

  it("Make Live checks it and the screen page shows it", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/screen-drafts.ts", "utf8")).toContain("stuckProblems(draft");
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("data-stuck-caller");
  });
});
