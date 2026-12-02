import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 34 (Abraham, Dec 2, 2026): Messages and triggers > Triggers. Today's triggers listed as they work;
   money and law ones locked with the reason (R7); the Owner's own triggers can be added, edited, removed, reordered
   and turned on or off, and never send anything until Claude connects them (R4). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { BUILTIN_TRIGGERS, TRIGGERS_KEY, applyTriggerOp, loadTriggers, parseTriggers, triggerConnected, type CustomTrigger } from "@/lib/message-triggers";
import { configDef, validateConfig } from "@/lib/config-registry";
import { publishNow, undoNow } from "@/lib/setting-publish";

const t = (id: string, extra: Partial<CustomTrigger> = {}): CustomTrigger => ({ id, name: "Day before reminder", event: "day_before_delivery", who: "customer", channel: "text", template: "", on: true, delayMinutes: 0, ...extra });
const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

beforeEach(async () => {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, TRIGGERS_KEY));
  clearSettingsCache();
});

describe("today's triggers", () => {
  it("money and law triggers are locked and say why; switchable ones name a real switch", () => {
    for (const id of ["phone_pay_link", "staff_pay_link", "payment_received", "phone_receipt", "stop_reply", "owner_paid_order"]) expect(BUILTIN_TRIGGERS.find((x) => x.id === id)?.locked).toBeTruthy();
    for (const x of BUILTIN_TRIGGERS.filter((b) => b.switchKey)) expect(x.switchKey! in SETTING_DEFAULTS).toBe(true);
    expect(BUILTIN_TRIGGERS.find((x) => x.id === "stop_reply")!.locked).toContain("STOP always stops");
  });
  it("nothing of the Owner's is set by default (R5)", async () => {
    expect(SETTING_DEFAULTS.messageTriggers).toBe("");
    expect(await loadTriggers()).toEqual([]);
  });
});

describe("the Owner's own triggers: the five controls", () => {
  it("add, edit, reorder, on/off and remove", () => {
    let l = ok(applyTriggerOp([], { op: "add", t: t("t1") }));
    l = ok(applyTriggerOp(l, { op: "add", t: t("t2", { name: "Thank you", event: "after_pickup", delayMinutes: 120 }) }));
    l = ok(applyTriggerOp(l, { op: "move", id: "t2", dir: "up" }));
    expect(l.map((x) => x.id)).toEqual(["t2", "t1"]);
    l = ok(applyTriggerOp(l, { op: "toggle", id: "t1" }));
    expect(l[1].on).toBe(false);
    l = ok(applyTriggerOp(l, { op: "edit", t: t("t1", { channel: "both", who: "owner" }) }));
    expect(l[1]).toMatchObject({ channel: "both", who: "owner" });
    l = ok(applyTriggerOp(l, { op: "remove", id: "t2" }));
    expect(l.map((x) => x.id)).toEqual(["t1"]);
  });
  it("refuses an unknown event, a bad delay or a template that is not the Owner's own", () => {
    expect(applyTriggerOp([], { op: "add", t: t("t3", { event: "nope" }) })).toMatchObject({ ok: false });
    expect(applyTriggerOp([], { op: "add", t: t("t3", { delayMinutes: -1 }) })).toMatchObject({ ok: false });
    expect(applyTriggerOp([], { op: "add", t: t("t3", { template: "msg_payment_link" }) })).toMatchObject({ ok: false });
    expect(parseTriggers("not json")).toMatchObject({ ok: false });
    expect(validateConfig(configDef(TRIGGERS_KEY)!, JSON.stringify([t("t1", { name: "" })]))).toMatchObject({ ok: false });
  });
  it("never sends: every trigger of the Owner's shows Needs Claude to connect", () => {
    expect(triggerConnected(t("t1"))).toBe(false);
    expect(readFileSync("src/app/admin/(app)/message-triggers/TriggersTab.tsx", "utf8")).toContain("Needs Claude to Connect");
  });
  it("saved with history and Undo, Owner only", async () => {
    await publishNow(TRIGGERS_KEY, JSON.stringify([t("t1")]), null, "Trigger added");
    clearSettingsCache();
    expect((await loadTriggers()).map((x) => x.id)).toEqual(["t1"]);
    await undoNow(TRIGGERS_KEY, null);
    clearSettingsCache();
    expect(await loadTriggers()).toEqual([]);
    const actions = readFileSync("src/app/admin/(app)/message-triggers/actions.ts", "utf8");
    expect(actions).toContain("await requireOwner()");
    expect(actions).toContain("addTriggerAction");
  });
});
