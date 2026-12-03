import { describe, expect, it } from "vitest";
import { screenPart, withScreenPart } from "@/lib/screen-history";
import { EMPTY_EDITOR, type Editor } from "@/lib/ivr/menu-editor";

/* Audit (Dec 3, 2026): Undo This Change on one screen put that screen's old lines and keys back but dropped the
   Owner's own screens from the draft (withScreenPart rebuilt the editor without them). Undo changes one screen only. */
describe("Undo on one screen keeps everything else in the draft", () => {
  const base: Editor = {
    ...EMPTY_EDITOR,
    layouts: { catalog_menu: [{ ref: "catalog_menu", on: false }] },
    keys: { cats: [{ key: "3", on: true, action: { type: "back" } }] },
    own: { winter: { name: "Winter specials", on: true } },
    extra: { "own:winter": [{ ref: "book_back", on: true }] },
  } as Editor;

  it("the Owner's own screens survive an undo on a built screen", () => {
    const after = withScreenPart(base, "cats", { layouts: {}, extra: [], keys: [] });
    expect(after.own).toEqual(base.own);
    expect(after.extra["own:winter"]).toEqual(base.extra["own:winter"]);
    expect(after.keys.cats).toBeUndefined();
    expect(after.layouts.catalog_menu).toEqual(base.layouts.catalog_menu); // another screen's lines are untouched
  });

  it("an own screen's lines and keys can be put back too", () => {
    const part = screenPart(base, "own:winter");
    expect(part.extra).toEqual([{ ref: "book_back", on: true }]);
    const cleared = withScreenPart(base, "own:winter", { layouts: {}, extra: [], keys: [] });
    expect(cleared.extra["own:winter"]).toBeUndefined();
    expect(withScreenPart(cleared, "own:winter", part).extra["own:winter"]).toEqual(part.extra);
    expect(cleared.own).toEqual(base.own);
  });
});
