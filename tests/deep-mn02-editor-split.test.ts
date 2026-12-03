import { describe, expect, it, vi } from "vitest";

/* Deep check MN-02 option c (Dec 3, 2026): scope "split" = two switches, every combination. Harness from
   editor-scope-both-ways.test.ts.

   Open question (editor switch scope), built both ways per Abraham's standing rule (Dec 2, 2026, 8:20 PM ET):
   "new" (the starting value) = the switch covers only the new-plan controls, older Phone screens changes play either
   way, exactly as today; "all" = the switch covers every Phone screens change, so off means the phone exactly as built. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false, bookingLock: () => ({ locked: false }) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { defaultLayout, toggleLine, EMPTY_EDITOR, onlyNewPlan } from "@/lib/ivr/menu-editor";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const SID = "CAscope";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550198" });
const set = (key: string, value: unknown) => db.insert(schema.appSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });

describe("MN-02 option c: split, two switches", () => {
  it("the old-changes switch starts on, and split is a choice", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneScreensOldChangesOn).toBe(true);
    expect(configDefs().find((x) => x.key === "phoneScreensEditorScope")!.choices).toContain("split");
    expect(configDefs().find((x) => x.key === "phoneScreensOldChangesOn")!.mode).toBe("edit");
  });

  it("an older change plays with the old switch on (new switch either way), and never with the old switch off", async () => {
    await call("incoming");
    const asBuilt = await call("cats");
    const e = toggleLine({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, false);
    await set("screenEditor", e);
    await set("phoneScreensEditorScope", "split");
    const combos: [boolean, boolean, boolean][] = [
      [true, false, true],
      [true, true, true],
      [false, false, false],
      [false, true, false],
    ];
    for (const [oldOn, newOn, changes] of combos) {
      await set("phoneScreensOldChangesOn", oldOn);
      await set("phoneScreensEditorOn", newOn);
      const xml = await call("cats");
      if (changes) expect(xml, `old ${oldOn} new ${newOn}`).not.toBe(asBuilt);
      else expect(xml, `old ${oldOn} new ${newOn}`).toBe(asBuilt);
    }
    await set("phoneScreensEditorOn", false);
    await set("phoneScreensOldChangesOn", true);
    await set("phoneScreensEditorScope", "new");
    await set("screenEditor", {});
  });

  it("only the new controls: the built screens' line changes are dropped, own screens kept", () => {
    const e = toggleLine({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, false);
    const withOwn = { ...e, extra: { "own:x": [{ ref: "book_back", on: true }] }, keys: { "own:x": [] } };
    const n = onlyNewPlan(withOwn as never);
    expect(n.layouts).toEqual({});
    expect(Object.keys(n.extra)).toEqual(["own:x"]);
  });
});

describe("MN-02: the editor switches at the top of Phone Screens", () => {
  it("shows the three switches with their values in Title Case", async () => {
    const { editorSwitchRows } = await import("@/lib/editor-switches");
    const { titleCase } = await import("@/lib/title-case");
    const rows = editorSwitchRows(SETTING_DEFAULTS as Record<string, unknown>);
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Use the Phone Screens Editor", "Off"],
      ["What the Switch Covers", "New Controls Only (Today)"],
      ["Changes Made Before December 2", "On"],
    ]);
    for (const r of rows) expect(r.label).toBe(titleCase(r.label));
    expect(editorSwitchRows({ phoneScreensEditorScope: "split" })[2].note).toBeUndefined();
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8")).toContain("data-editor-switches");
  });
});
