import { describe, expect, it, vi } from "vitest";

/* New plan 9C item 19 (Abraham, Dec 2, 2026): the Owner's own screens, with their own lines and keys, reached from a
   key set to go to them; only with the Use the Phone screens editor switch on. Off: exactly today's phone line. */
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
import { EMPTY_EDITOR, parseEditor, setKey, stripPauses, type Editor } from "@/lib/ivr/menu-editor";
import { stuckProblems } from "@/lib/screen-stuck";
import { keyTargetProblem } from "@/lib/screen-keys";

const SID = "CAown";
const call = (action: string, q: Record<string, string> = {}, digits?: string) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...(digits ? { Digits: digits } : {}) }, callSid: SID, from: "+18455550144" });
const set = (key: string, value: unknown) => db.insert(schema.appSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });

const editor: Editor = {
  ...EMPTY_EDITOR,
  own: { winter: { name: "Winter specials", on: true } },
  extra: { "own:winter": [{ ref: "book_back", on: true }] },
  keys: {
    menu: [{ key: "5", on: true, action: { type: "screen", target: "own:winter" } }],
    "own:winter": [{ key: "1", on: true, action: { type: "screen", target: "book" } }],
  },
};

describe("Own screens", () => {
  it("the model keeps them; off, they and any key to them are stripped", () => {
    const e = parseEditor(editor);
    expect(e.own?.winter).toEqual({ name: "Winter specials", on: true });
    const off = stripPauses(e);
    expect(off.extra["own:winter"]).toBeUndefined();
    expect(off.keys["own:winter"]).toBeUndefined();
    expect(off.keys.menu).toEqual([]);
  });

  it("keys can be set on an own screen; a key to a missing own screen is refused", () => {
    expect("error" in setKey(editor, "own:winter", { key: "2", on: true, action: { type: "back" } })).toBe(false);
    expect("error" in setKey(editor, "own:nope", { key: "2", on: true, action: { type: "back" } })).toBe(true);
    const t = { products: new Map(), lines: new Set<string>(), hotline: null, ownScreens: new Set(["winter"]) };
    expect(keyTargetProblem({ type: "screen", target: "own:winter" }, t)).toBeNull();
    expect(keyTargetProblem({ type: "screen", target: "own:gone" }, t)).toMatch(/no longer exists/);
  });

  it("a screen that is on with no line on is a stuck caller", () => {
    expect(stuckProblems({ ...editor, extra: { "own:winter": [{ ref: "book_back", on: false }] } }).map((p) => p.screen)).toContain("own:winter");
    expect(stuckProblems(editor).filter((p) => p.screen === "own:winter")).toEqual([]);
  });

  it("on the call: switch on, key 5 goes to the own screen, it plays its line, its key 1 goes to the bookings menu; switch off, as today", async () => {
    await call("incoming");
    await set("screenEditor", {});
    const today = await call("menu-choice", {}, "5");
    await set("screenEditor", editor);
    expect(await call("menu-choice", {}, "5")).toBe(today); // switch off: key 5 as today
    expect(await call("own-screen", { s: "winter" })).toContain("/api/voice/menu"); // switch off: never plays
    await set("phoneScreensEditorOn", true);
    expect(await call("menu-choice", {}, "5")).toContain("/api/voice/own-screen?s=winter");
    const xml = await call("own-screen", { s: "winter" });
    expect(xml).toContain("To go back, press star.");
    expect(xml).toContain("own-screen-choice?s=winter");
    expect(await call("own-screen-choice", { s: "winter" }, "1")).toContain("/api/voice/book");
    expect(await call("own-screen-choice", { s: "winter" }, "*")).toContain("/api/voice/menu");
    expect(await call("own-screen-choice", { s: "winter" }, "7")).toContain("own-screen?s=winter");
    expect(await call("own-screen", { s: "winter", n: "3" })).toContain("/api/voice/menu"); // no key three times: the main menu
    await set("phoneScreensEditorOn", false);
    await set("screenEditor", {});
  });
});
