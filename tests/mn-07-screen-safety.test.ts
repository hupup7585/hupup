import { describe, expect, it, vi } from "vitest";

/* MN-07 (owner options, Dec 3, 2026): what Make Live does with an unsafe Phone screens edit (screenSafetyMode).
 * block (default, today) = refuse every stuck-caller problem and broken key; block_critical = refuse only loops, no way
 * out and keys to a missing screen (a silent screen is warned); warn = warn only. Other broken keys: refused always. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { MENU_COMBOS } from "@/lib/ivr/prompts";
import { EMPTY_EDITOR, defaultLayout, type Editor } from "@/lib/ivr/menu-editor";
import { draftEditor, editingEditor, liveEditor, publishScreens, saveScreenDraft } from "@/lib/screen-drafts";
import { safetySplit, stuckProblems, type ScreenSafetyMode } from "@/lib/screen-stuck";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const menuId = Object.keys(MENU_COMBOS).find((k) => defaultLayout(k).length > 1)!;
const loop: Editor = { ...EMPTY_EDITOR, keys: { cart: [{ key: "7", on: true, action: { type: "play", lines: [] } }] } };
const deletedScreen: Editor = { ...EMPTY_EDITOR, keys: { cart: [{ key: "7", on: true, action: { type: "screen", target: "no-such-screen" } }] } };
const deletedOwn: Editor = { ...EMPTY_EDITOR, keys: { cart: [{ key: "6", on: true, action: { type: "screen", target: "own:gone" } }] } };
const silent: Editor = { ...EMPTY_EDITOR, layouts: { [menuId]: defaultLayout(menuId).map((l) => ({ ...l, on: false })) } };
const archivedItem: Editor = { ...EMPTY_EDITOR, keys: { cart: [{ key: "7", on: true, action: { type: "item", productId: 999999 } }] } };

const setMode = async (mode: ScreenSafetyMode) => {
  await db.insert(schema.appSettings).values({ key: "screenSafetyMode", value: mode as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: mode as never } });
  clearSettingsCache();
};
/** Put this editor in the draft and try Make Live; true when it went live. */
const tryLive = async (e: Editor) => {
  const before = await editingEditor();
  await saveScreenDraft("cart", before, e, 1, "test");
  try {
    await publishScreens(1, "mn-07 test");
    return true;
  } catch (err) {
    expect(String(err)).toMatch(/Not (made live|published)/);
    return false;
  } finally {
    // back to nothing live, no draft
    await db.insert(schema.appSettings).values({ key: "screenEditor", value: null as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: null as never } });
    await db.insert(schema.appSettings).values({ key: "screenEditorDraft", value: null as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: null as never } });
  }
};

describe("MN-07 the setting", () => {
  it("starts as today (block) with three answers", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).screenSafetyMode).toBe("block");
    expect(configDefs().find((x) => x.key === "screenSafetyMode")!.choices).toEqual(["block", "block_critical", "warn"]);
  });
  it("a loop and a main menu with no way out are critical; a silent screen is not", () => {
    expect(stuckProblems(loop)[0].critical).toBe(true);
    expect(stuckProblems(silent)[0].critical).toBeFalsy();
  });
  it("the split under each answer (pure)", () => {
    const keyBroken = [{ screen: "cart", key: "7", problem: "x" }];
    for (const [mode, blocksLoop, blocksSilent, blocksScreenKey] of [["block", true, true, true], ["block_critical", true, false, true], ["warn", false, false, false]] as const) {
      expect(safetySplit(loop, stuckProblems(loop), [], mode).blockStuck.length > 0, `${mode} loop`).toBe(blocksLoop);
      expect(safetySplit(silent, stuckProblems(silent), [], mode).blockStuck.length > 0, `${mode} silent`).toBe(blocksSilent);
      expect(safetySplit(deletedScreen, [], keyBroken, mode).blockKeys.length > 0, `${mode} missing screen`).toBe(blocksScreenKey);
      expect(safetySplit(archivedItem, [], keyBroken, mode).blockKeys.length > 0, `${mode} archived item`).toBe(true);
    }
  });
});

describe("MN-07 Make Live under each answer", () => {
  it("block (default, today): a loop, a key to a deleted screen and a silent screen are all refused", async () => {
    expect(await tryLive(loop)).toBe(false);
    expect(await tryLive(deletedScreen)).toBe(false);
    expect(await tryLive(deletedOwn)).toBe(false);
    expect(await tryLive(silent)).toBe(false);
    expect(await tryLive(archivedItem)).toBe(false);
  });
  it("block_critical: the loop and the key to a deleted screen are refused; the silent screen goes live", async () => {
    await setMode("block_critical");
    expect(await tryLive(loop)).toBe(false);
    expect(await tryLive(deletedScreen)).toBe(false);
    expect(await tryLive(deletedOwn)).toBe(false);
    expect(await tryLive(silent)).toBe(true);
    expect(await tryLive(archivedItem)).toBe(false);
  });
  it("warn: the loop, the key to a deleted screen and the silent screen go live; an archived item is still refused", async () => {
    await setMode("warn");
    expect(await tryLive(loop)).toBe(true);
    expect(await tryLive(deletedScreen)).toBe(true);
    expect(await tryLive(silent)).toBe(true);
    expect(await tryLive(archivedItem)).toBe(false);
    await setMode("block");
    expect(await draftEditor()).toBeNull();
    expect((await liveEditor()).keys).toEqual({});
  });
  it("the screen page reads the answer and says when Make Live is refused or allowed", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8");
    expect(page).toContain("screenSafetyModeOf(allSettings.screenSafetyMode)");
    expect(page).toContain("Make Live is refused until this is fixed:");
    expect(page).toContain("Make Live is allowed by your setting");
  });
});
