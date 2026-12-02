import { describe, expect, it, vi } from "vitest";

/* New plan 3B item 1h and 3J item 2 (Abraham, Dec 2, 2026): a pause after a line, set on Phone screens. It reaches
   callers only with the Owner's switch "Use the Phone screens editor" on; off (the starting value), the phone line is
   exactly as today. */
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
import { defaultLayout, parseEditor, setLinePause, stripPauses, EMPTY_EDITOR } from "@/lib/ivr/menu-editor";
import { SETTING_DEFAULTS } from "@/lib/settings";

const SID = "CApause";
const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: SID }, callSid: SID, from: "+18455550199" });
const set = (key: string, value: unknown) => db.insert(schema.appSettings).values({ key, value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });

describe("Pause after a line, behind the Owner's switch", () => {
  it("the switch starts off", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneScreensEditorOn).toBe(false);
  });

  it("the model keeps only the allowed pauses and strips them cleanly", () => {
    const e = setLinePause({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, 750);
    expect(e.layouts.book_r2[0].pause).toBe(750);
    expect(parseEditor({ layouts: { cats: [{ ref: "x", on: true, pause: 333 }] } }).layouts.cats[0].pause).toBeUndefined();
    expect(stripPauses(e).layouts.book_r2[0]).toEqual({ ref: e.layouts.book_r2[0].ref, on: true });
  });

  it("switch off: the same phone instructions as with nothing saved; switch on: the pause plays after the line", async () => {
    await call("incoming");
    const before = await call("cats");
    const e = setLinePause({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, 750);
    await set("screenEditor", e);
    const off = await call("cats");
    expect(off).toBe(before);
    expect(off).not.toContain("pause-750ms");
    await set("phoneScreensEditorOn", true);
    const on = await call("cats");
    expect(on).toContain("pause-750ms");
    await set("phoneScreensEditorOn", false);
    expect(await call("cats")).toBe(before);
  });
});

describe("New key actions (3D item 4): open an item list, hang up after a goodbye line", () => {
  const keyCall = (digit: string) => handleVoice({ action: "cats-choice", query: new URLSearchParams(), body: { CallSid: SID, Digits: digit }, callSid: SID, from: "+18455550199" });
  it("act only with the switch on; off, the key does what it does today", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
    await set("phoneScreensEditorOn", false);
    await set("screenEditor", {});
    const today = await keyCall("3");
    await set("screenEditor", { keys: { cats: [{ key: "3", on: true, action: { type: "hangup", line: "book_back" } }, { key: "2", on: true, action: { type: "category", categoryId: c.id } }] } });
    expect(await keyCall("3")).toBe(today); // switch off: as today
    await set("phoneScreensEditorOn", true);
    const hung = await keyCall("3");
    expect(hung).toContain("<Hangup/>");
    expect(hung).toContain("To go back, press star.");
    expect(await keyCall("2")).toContain(`/api/voice/category?c=${c.id}`);
    await set("phoneScreensEditorOn", false);
    await set("screenEditor", {});
  });

  it("targets are checked: a missing list or goodbye line is refused", async () => {
    const { keyTargetProblem } = await import("@/lib/screen-keys");
    const t = { products: new Map(), lines: new Set(["book_back"]), hotline: null, categories: new Map([[5, { name: "Laser Tag", active: true }], [6, { name: "Old", active: false }]]) };
    expect(keyTargetProblem({ type: "category", categoryId: 5 }, t)).toBeNull();
    expect(keyTargetProblem({ type: "category", categoryId: 6 }, t)).toMatch(/switched off/);
    expect(keyTargetProblem({ type: "category", categoryId: 9 }, t)).toMatch(/no longer exists/);
    expect(keyTargetProblem({ type: "hangup" }, t)).toBeNull();
    expect(keyTargetProblem({ type: "hangup", line: "nope" }, t)).toMatch(/does not exist/);
  });
});
