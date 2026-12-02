import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 33 (Abraham, Dec 2, 2026): Messages and triggers > Templates. With nothing changed, everything is
   sent exactly as today (R5); the driver list can be reordered, turned off and added to; the Owner's own words are
   sent only after he approves them; every change is in the history with Undo. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { clearSettingsCache } from "@/lib/settings";
import { clearWordsCache, loadWords, word } from "@/lib/customer-words";
import { DELIVERY_TEMPLATES } from "@/lib/delivery-templates";
import { EMPTY_STATE, TEMPLATES_KEY, applyTemplateOp, builtinDriverOn, customDriverText, driverChoices, parseTemplates, type TemplateState } from "@/lib/message-templates";
import { configDef, validateConfig } from "@/lib/config-registry";
import { publishNow, undoNow } from "@/lib/setting-publish";

const apply = (s: TemplateState, o: Parameters<typeof applyTemplateOp>[1]) => {
  const r = applyTemplateOp(s, o);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

beforeEach(async () => {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, TEMPLATES_KEY));
  clearSettingsCache();
  clearWordsCache();
});

describe("nothing changed = today exactly (R5)", () => {
  it("the payment link texts from Admin keep today's words", async () => {
    await loadWords();
    expect(word("paylinktext.newBooking", { number: "1094", date: "Sunday, December 6", amount: "150.00", minutes: 25, link: "L" })).toBe("Hup Up Attractions order #1094 for Sunday, December 6: $150.00. Pay securely within 25 minutes to confirm: L");
    expect(word("paylinktext.orderPage", { number: "1094", date: "Sunday, December 6", amount: "150.00", link: "L" })).toBe("Hup Up Attractions order #1094 for Sunday, December 6: $150.00 due. Pay securely here: L");
  });
  it("both Admin pages send them through the Owner's words, not fixed code", () => {
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain('word("paylinktext.newBooking"');
    expect(readFileSync("src/app/admin/(app)/orders/actions.ts", "utf8")).toContain('word("paylinktext.orderPage"');
    expect(readFileSync("src/app/admin/(app)/orders/actions.ts", "utf8")).not.toContain("due. Pay securely here: ${link}");
  });
  it("the driver list is today's four approved texts, in today's order", async () => {
    expect((await driverChoices()).map((c) => c.key)).toEqual(Object.keys(DELIVERY_TEMPLATES));
    expect(await builtinDriverOn("delay")).toBe(true);
  });
});

describe("the driver list: reorder, on/off, add", () => {
  it("moves, turns off (kept) and on again", () => {
    let s = apply(EMPTY_STATE, { op: "move", key: "deliverytext.delay", dir: "up" });
    expect(s.order.slice(0, 3)).toEqual(["deliverytext.on_the_way", "deliverytext.delay", "deliverytext.delivered"]);
    expect(applyTemplateOp(s, { op: "move", key: "deliverytext.on_the_way", dir: "up" })).toMatchObject({ ok: false });
    s = apply(s, { op: "toggle", key: "deliverytext.delivered" });
    expect(s.off).toEqual(["deliverytext.delivered"]);
    expect(apply(s, { op: "toggle", key: "deliverytext.delivered" }).off).toEqual([]);
  });
  it("a new driver text joins the list only after the Owner approves its words", () => {
    let s = apply(EMPTY_STATE, { op: "add", id: "c1", label: "Running Late", use: "driver", words: "Hup Up Attractions: we are running about 15 minutes late. Thank you!" });
    expect(s.custom[0]).toMatchObject({ text: null, draft: expect.stringContaining("15 minutes") });
    s = apply(s, { op: "approve", id: "c1" });
    expect(s.custom[0]).toMatchObject({ text: expect.stringContaining("15 minutes"), draft: null });
    s = apply(s, { op: "draft", id: "c1", words: "Hup Up Attractions: we are running late. Thank you!" });
    expect(s.custom[0].text).toContain("15 minutes"); // the approved words stay until the new ones are approved
    s = apply(s, { op: "remove", id: "c1" });
    expect(s.custom).toEqual([]);
  });
  it("a driver text is approved only if it names Hup Up Attractions (Dec 2 audit); other templates are not held to it", () => {
    const s = apply(EMPTY_STATE, { op: "add", id: "c3", label: "Late", use: "driver", words: "We are running late." });
    expect(applyTemplateOp(s, { op: "approve", id: "c3" })).toMatchObject({ ok: false, error: expect.stringContaining("Hup Up Attractions") });
    const fixed = apply(s, { op: "draft", id: "c3", words: "Hup Up Attractions: we are running late." });
    expect(apply(fixed, { op: "approve", id: "c3" }).custom[0].text).toContain("Hup Up Attractions");
    // All Settings uses the same check
    expect(validateConfig(configDef(TEMPLATES_KEY)!, JSON.stringify({ order: [], off: [], custom: [{ id: "c3", label: "Late", use: "driver", text: "We are late.", draft: null }] }))).toMatchObject({ ok: false });
    expect(validateConfig(configDef(TEMPLATES_KEY)!, JSON.stringify({ order: [], off: [], custom: [{ id: "c3", label: "Late", use: "driver", text: "Hup Up Attractions: we are late.", draft: null }] }))).toMatchObject({ ok: true });
    const other = apply(EMPTY_STATE, { op: "add", id: "c4", label: "Note", use: "other", words: "Thank you." });
    expect(applyTemplateOp(other, { op: "approve", id: "c4" })).toMatchObject({ ok: true });
  });
  it("refuses blanks it cannot fill, tags, empty and too-long words", () => {
    for (const words of ["Hi {name}", "<b>hi</b>", "  ", "x".repeat(321)]) expect(applyTemplateOp(EMPTY_STATE, { op: "add", id: "c2", label: "X", use: "driver", words })).toMatchObject({ ok: false });
    expect(parseTemplates('{"order":["deliverytext.nope"],"off":[],"custom":[]}')).toMatchObject({ ok: false });
    expect(parseTemplates("")).toEqual({ ok: true, value: EMPTY_STATE });
  });
  it("the setting has the same check on All settings, and is marked as customer words", () => {
    const def = configDef(TEMPLATES_KEY)!;
    expect(def.wording).toBe(true);
    expect(validateConfig(def, '{"order":[],"off":[],"custom":[{"id":"c1","label":"A","use":"driver","text":"Hi {x}","draft":null}]}')).toMatchObject({ ok: false });
  });
});

describe("saved through the settings history, with Undo (R6)", () => {
  it("what drivers see follows the saved list; off is not sent; Undo brings the list back", async () => {
    let s = apply(EMPTY_STATE, { op: "add", id: "c5", label: "Running Late", use: "driver", words: "Hup Up Attractions: we are running late. Thank you!" });
    await publishNow(TEMPLATES_KEY, JSON.stringify(s), null, "add");
    clearSettingsCache();
    expect((await driverChoices()).some((c) => c.key === "custom.c5")).toBe(false); // not approved yet
    expect(await customDriverText("custom.c5")).toBeNull();
    s = apply(apply(s, { op: "approve", id: "c5" }), { op: "toggle", key: "deliverytext.delay" });
    await publishNow(TEMPLATES_KEY, JSON.stringify(s), null, "approve");
    clearSettingsCache();
    const keys = (await driverChoices()).map((c) => c.key);
    expect(keys).toContain("custom.c5");
    expect(keys).not.toContain("delay");
    expect(await builtinDriverOn("delay")).toBe(false);
    expect(await customDriverText("custom.c5")).toEqual({ label: "Running Late", text: "Hup Up Attractions: we are running late. Thank you!" });
    await undoNow(TEMPLATES_KEY, null);
    clearSettingsCache();
    expect(await builtinDriverOn("delay")).toBe(true);
    expect(await customDriverText("custom.c5")).toBeNull();
    const logged = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, TEMPLATES_KEY));
    expect(logged.length).toBeGreaterThanOrEqual(3);
  });
  it("the driver action sends only an on, approved text, with its words read on the server", () => {
    const src = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    expect(src).toContain("builtinDriverOn(key as TemplateKey)");
    expect(src).toContain("customDriverText(key)");
    expect(src).toContain("custom ? custom.text : await deliveryTextBody");
  });
  it("the page is Owner only and in the side menu", () => {
    expect(readFileSync("src/app/admin/(app)/message-triggers/page.tsx", "utf8")).toContain("await requireOwner()");
    expect(readFileSync("src/app/admin/(app)/message-triggers/actions.ts", "utf8")).toContain("await requireOwner()");
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('"/admin/message-triggers"');
  });
});
