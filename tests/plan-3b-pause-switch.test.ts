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

describe("When a line plays (3B item 1g)", () => {
  it("model: kept only for known cases; a case that does not hold turns the line off for that step", async () => {
    const { applyLayout, setLineWhen, wholeFits } = await import("@/lib/ivr/menu-editor");
    expect(parseEditor({ layouts: { book_r2: [{ ref: "x", on: true, when: "nonsense" }] } }).layouts.book_r2[0].when).toBeUndefined();
    const e = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "officeClosed");
    const parts = defaultLayout("book_r2").map((l) => l.ref);
    expect(applyLayout(e.layouts.book_r2, parts, { officeClosed: false })).not.toContain(parts[0]);
    expect(applyLayout(e.layouts.book_r2, parts, { officeClosed: true })).toContain(parts[0]);
    expect(applyLayout(e.layouts.book_r2, parts)).toContain(parts[0]); // no facts: plays
    expect(wholeFits("book_r2", parts, e.layouts.book_r2, { whole_book_r2: { recordingId: 1 } } as never)).toBe(false); // a condition stops the combined recording
    expect(stripPauses(e).layouts.book_r2[0].when).toBeUndefined();
  });

  it("on the call: with the switch on, an after-hours-only line is skipped while the office is open (mocked open)", async () => {
    const { setLineWhen } = await import("@/lib/ivr/menu-editor");
    await set("phoneScreensEditorOn", false);
    await set("screenEditor", {});
    const before = await call("cats");
    const e = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "officeClosed");
    await set("screenEditor", e);
    expect(await call("cats")).toBe(before); // switch off: as today
    await set("phoneScreensEditorOn", true);
    const on = await call("cats");
    expect(on).not.toContain("For jumping balloons, press 1.");
    expect(on).toContain("To go back, press star.");
    await set("phoneScreensEditorOn", false);
    await set("screenEditor", {});
  });
});

describe("When a line plays: only when a switch is on (3B item 1g)", () => {
  it("keeps the switch it names; off when that switch is off", async () => {
    const { applyLayout, setLineWhen } = await import("@/lib/ivr/menu-editor");
    const e = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "switchOn", "phoneExtraBalloonsOn");
    expect(e.layouts.book_r2[0]).toMatchObject({ when: "switchOn", switchKey: "phoneExtraBalloonsOn" });
    expect(parseEditor(e).layouts.book_r2[0].switchKey).toBe("phoneExtraBalloonsOn");
    expect(parseEditor({ layouts: { x: [{ ref: "a", on: true, when: "switchOn" }] } }).layouts.x[0].when).toBeUndefined(); // no switch named: every time
    const parts = defaultLayout("book_r2").map((l) => l.ref);
    expect(applyLayout(e.layouts.book_r2, parts, { switches: { phoneExtraBalloonsOn: false } })).not.toContain(parts[0]);
    expect(applyLayout(e.layouts.book_r2, parts, { switches: { phoneExtraBalloonsOn: true } })).toContain(parts[0]);
    // clearing it returns the line to every time
    expect(setLineWhen(e, { layout: "book_r2" }, 0, null).layouts.book_r2[0].when).toBeUndefined();
  });
});

describe("When a line plays: first time on this screen only (3B item 1g)", () => {
  it("model: off once the screen was seen on this call", async () => {
    const { applyLayout, setLineWhen } = await import("@/lib/ivr/menu-editor");
    const e = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "firstTime");
    const parts = defaultLayout("book_r2").map((l) => l.ref);
    expect(applyLayout(e.layouts.book_r2, parts, { seen: [] }, "book_r2")).toContain(parts[0]);
    expect(applyLayout(e.layouts.book_r2, parts, { seen: ["book_r2"] }, "book_r2")).not.toContain(parts[0]);
  });
});

describe("First time on this screen, on a real call step", () => {
  it("plays the line the first time only; switch off: every time, as today", async () => {
    const { setLineWhen } = await import("@/lib/ivr/menu-editor");
    const e = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "firstTime");
    await set("screenEditor", e);
    await set("phoneScreensEditorOn", true);
    const sid = "CAfirst";
    const c = (a: string) => handleVoice({ action: a, query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550123" });
    await c("incoming");
    expect(await c("cats")).toContain("For jumping balloons, press 1.");
    expect(await c("cats")).not.toContain("For jumping balloons, press 1.");
    await set("phoneScreensEditorOn", false);
    expect(await c("cats")).toContain("For jumping balloons, press 1.");
    await set("screenEditor", {});
  });
});

describe("new plan B5 (RS #14): known-customer case in the screens editor", () => {
  it("a line set to 'saved customer' plays only for a saved customer, and 'not saved' only for a new caller", async () => {
    const { LINE_WHENS, WHEN_LABEL, setLineWhen, applyLayout } = await import("@/lib/ivr/menu-editor");
    expect(LINE_WHENS).toContain("knownCaller");
    expect(LINE_WHENS).toContain("newCaller");
    expect(WHEN_LABEL.knownCaller).toMatch(/saved customer/);
    const known = setLineWhen({ ...EMPTY_EDITOR, layouts: { book_r2: defaultLayout("book_r2") } }, { layout: "book_r2" }, 0, "knownCaller");
    const p = applyLayout(known.layouts.book_r2, defaultLayout("book_r2").map((l) => l.ref), { knownCaller: true, newCaller: false });
    const q = applyLayout(known.layouts.book_r2, defaultLayout("book_r2").map((l) => l.ref), { knownCaller: false, newCaller: true });
    expect(p.length).toBeGreaterThan(q.length);
    expect(applyLayout(known.layouts.book_r2, defaultLayout("book_r2").map((l) => l.ref)).length).toBe(p.length); // no facts: plays
  });
});
