import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Delivery idea #5 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET): a one-tap Running Late message from a
   stop. Off by default (runningLateButton empty = today). Options: the approved Delivery delay words or the Owner's
   own driver text ({minutes} filled in), the minute choices, text / email / both, a limit per stop per day, who may
   send (all or office), and an Owner alert (Off). Never on Shabbos or Yom Tov. In-memory database; nothing is sent. */
const h = vi.hoisted(() => ({
  st: {} as Record<string, unknown>,
  texts: [] as { phone: string; body: string; email: string | null | undefined; event: string }[],
  emails: [] as { to: string; body: string }[],
  alerts: [] as string[],
  consent: true,
  gate: null as Promise<void> | null,
  tpl: { off: [] as string[], custom: [] as { id: string; label: string; text: string; use: string }[] },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.st }) };
});
vi.mock("@/lib/message-templates", async (orig) => {
  const real = await orig<typeof import("@/lib/message-templates")>();
  return {
    ...real,
    customDriverText: async (key: string) => {
      if (h.tpl.off.includes(key)) return null;
      const c = h.tpl.custom.find((x) => `custom.${x.id}` === key && x.use === "driver");
      return c ? { label: c.label, text: c.text } : null;
    },
    builtinDriverOn: async (key: string) => !h.tpl.off.includes(key),
  };
});
vi.mock("@/lib/delivery-text-words", () => ({ deliveryTextBody: async () => "Hello, this is Hup Up Attractions. Your delivery is experiencing a delay. We will update you as soon as possible. Thank you for your patience." }));
vi.mock("@/lib/notify", () => ({
  sendOrderText: async (i: { phone: string; body: string; email?: string | null; event: string }) => {
    h.texts.push({ phone: i.phone, body: i.body, email: i.email, event: i.event });
    if (h.gate) await h.gate;
    if (h.consent) return { texted: true, emailed: false, message: "Texted" };
    if (i.email) return (h.emails.push({ to: i.email, body: i.body }), { texted: false, emailed: true, message: "emailed" });
    return { texted: false, emailed: false, message: "No text consent; call or email." };
  },
  sendEmail: async (to: string, _s: string, body: string) => (h.emails.push({ to, body }), { sent: true }),
}));
vi.mock("@/lib/owner-alert-routes", async (orig) => ({ ...(await orig<Record<string, unknown>>()), ownerAlertEmail: async (id: string, _to: string, subject: string) => (h.alerts.push(`${id}: ${subject}`), { sent: true }) }));
vi.mock("@/lib/sms", async (orig) => ({ ...(await orig<typeof import("@/lib/sms")>()), restNow: (d: Date) => d.toISOString().startsWith("2026-12-05") }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { OWNER_ALERT_LIST } from "@/lib/owner-alert-routes";
import { fillLate, runningLateButton, runningLateRules, sendRunningLate } from "@/lib/running-late";

const THU = new Date("2026-12-03T17:00:00Z");
const driver = { userId: 7, role: "delivery", name: "Yossi" };
const office = { userId: 1, role: "owner", name: "Owner" };
let orderId = 0;
let noEmailOrder = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Chaya", phone: "+18455550701", email: "chaya@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", customerId: c.id, textPhone: "+18455550702", eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
  orderId = o.id;
  const [c2] = await db.insert(schema.customers).values({ name: "No Email", phone: "+18455550703" }).returning();
  const [o2] = await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", customerId: c2.id, eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
  noEmailOrder = o2.id;
});
beforeEach(() => {
  h.texts.length = 0;
  h.emails.length = 0;
  h.alerts.length = 0;
  h.consent = true;
  h.tpl = { off: [], custom: [{ id: "c4", label: "Late", text: "Hup Up Attractions: we are running about {minutes} late. Thank you!", use: "driver" }, { id: "c5", label: "Promo", text: "x", use: "other" }] };
});

describe("Delivery idea #5: Running Late", () => {
  it("Off to start: no button, nothing sent (today)", async () => {
    expect(SETTING_DEFAULTS.runningLateButton).toBe("");
    expect(SETTING_DEFAULTS.runningLateChannel).toBe("text");
    expect(SETTING_DEFAULTS.runningLateMaxPerStop).toBe("2");
    expect(SETTING_DEFAULTS.runningLateWho).toBe("all");
    h.st = {};
    expect(await runningLateButton({ ...SETTING_DEFAULTS } as never, "delivery")).toBeNull();
    expect(await sendRunningLate({ orderId, stop: "delivery", minutes: 15, staff: driver, now: THU })).toMatchObject({ ok: false });
    expect(h.texts).toEqual([]);
    expect(OWNER_ALERT_LIST.find((a) => a.id === "running_late")).toMatchObject({ defaultOff: true });
  });

  it("the settings are checked in Admin", () => {
    expect(validateConfig(configDef("runningLateButton")!, "delay")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("runningLateButton")!, "custom.c4")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("runningLateButton")!, "we are late")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("runningLateMinutes")!, "10, 20")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("runningLateMinutes")!, "10, 999")).toMatchObject({ ok: false });
    expect(runningLateRules({ runningLateButton: "delay", runningLateMinutes: "45, 15, 15, 1, x" })).toMatchObject({ on: true, minutes: [15, 45] });
    expect(runningLateRules({ runningLateButton: "custom.c4", runningLateMaxPerStop: "9", runningLateChannel: "fax" })).toMatchObject({ max: 2, channel: "text" });
    expect(fillLate("Running about {minutes} late.", 30)).toBe("Running about 30 minutes late.");
    expect(fillLate("Running late {minutes}.", null)).toBe("Running late.");
  });

  it("delay: the approved Delivery delay words, at the order's text number, one tap (no minutes needed)", async () => {
    h.st = { runningLateButton: "delay" };
    expect(await runningLateButton(h.st, "delivery")).toEqual({ minutes: null });
    expect(await sendRunningLate({ orderId, stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: true, message: "Texted the customer." });
    expect(h.texts).toEqual([{ phone: "+18455550702", body: expect.stringContaining("experiencing a delay"), email: "chaya@example.com", event: "delivery_running_late" }]);
    // the activity record (o26 audit sweep: sendRunningLate records who sent it, for which order and stop)
    const { eq } = await import("drizzle-orm");
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "delivery.running_late"))).toEqual([expect.objectContaining({ userId: 7, entityType: "order", entityId: String(orderId), after: expect.objectContaining({ stop: "delivery", texted: true }) })]);
  });

  it("the Owner's own driver text with {minutes}: a minute choice is needed and filled in; a choice not offered is refused", async () => {
    h.st = { runningLateButton: "custom.c4", runningLateMinutes: "20, 40", runningLateMaxPerStop: "5" };
    expect(await runningLateButton(h.st, "delivery")).toEqual({ minutes: [20, 40] });
    expect(await sendRunningLate({ orderId, stop: "pickup", minutes: null, staff: driver, now: THU })).toMatchObject({ ok: false, message: "Choose how many minutes late." });
    expect(await sendRunningLate({ orderId, stop: "pickup", minutes: 25, staff: driver, now: THU })).toMatchObject({ ok: false });
    expect(await sendRunningLate({ orderId, stop: "pickup", minutes: 40, staff: driver, now: THU })).toMatchObject({ ok: true });
    expect(h.texts[0].body).toBe("Hup Up Attractions: we are running about 40 minutes late. Thank you!");
  });

  it("only approved, switched-on words: a turned-off or non-driver template shows no button and sends nothing", async () => {
    h.st = { runningLateButton: "custom.c4" };
    h.tpl.off = ["custom.c4"];
    expect(await runningLateButton(h.st, "owner")).toBeNull();
    expect(await sendRunningLate({ orderId, stop: "delivery", minutes: 15, staff: office, now: THU })).toMatchObject({ ok: false });
    h.st = { runningLateButton: "custom.c5" };
    expect(await runningLateButton(h.st, "owner")).toBeNull();
    h.st = { runningLateButton: "delay" };
    h.tpl.off = ["delay"];
    expect(await runningLateButton(h.st, "owner")).toBeNull();
    expect(h.texts).toEqual([]);
  });

  it("the limit per stop per day (2 to start); the other stop has its own count", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Limit", phone: "+18455550711" }).returning();
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", customerId: c.id, eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
    h.st = { runningLateButton: "delay" };
    expect((await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: THU })).ok).toBe(true);
    expect((await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: THU })).ok).toBe(true);
    expect(await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: false, message: "Already sent 2 times for this stop today." });
    expect((await sendRunningLate({ orderId: o.id, stop: "pickup", minutes: null, staff: driver, now: THU })).ok).toBe(true);
    h.st = { runningLateButton: "delay", runningLateMaxPerStop: "1" };
    expect((await sendRunningLate({ orderId: o.id, stop: "pickup", minutes: null, staff: driver, now: THU })).ok).toBe(false);
    expect((await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: new Date("2026-12-04T17:00:00Z") })).ok).toBe(true); // the next day
  });

  it("a second tap while the first is still sending is refused (one send); a send that fails frees the stop for the next tap", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Double Tap", phone: "+18455550712" }).returning();
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", customerId: c.id, eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning();
    h.st = { runningLateButton: "delay", runningLateMaxPerStop: "1" };
    let open = () => {};
    h.gate = new Promise<void>((r) => (open = r));
    const first = sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: THU });
    for (let i = 0; i < 200 && h.texts.length === 0; i++) await new Promise((r) => setTimeout(r, 5)); // the first send is under way
    expect(await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: office, now: THU })).toEqual({ ok: false, message: "Already being sent for this stop. Check the order's messages in a moment." });
    open();
    h.gate = null;
    expect((await first).ok).toBe(true);
    expect(h.texts).toHaveLength(1);
    expect((await sendRunningLate({ orderId: o.id, stop: "delivery", minutes: null, staff: driver, now: THU })).message).toBe("Already sent 1 time for this stop today.");
    h.consent = false; // no consent and no email: nothing goes out, and the claim is let go
    expect((await sendRunningLate({ orderId: o.id, stop: "pickup", minutes: null, staff: driver, now: THU })).ok).toBe(false);
    h.consent = true;
    expect((await sendRunningLate({ orderId: o.id, stop: "pickup", minutes: null, staff: driver, now: THU })).ok).toBe(true);
  });

  it("channel: text (email only without text consent), email, both", async () => {
    const fresh = async () => {
      const [c] = await db.insert(schema.customers).values({ name: "Ch", phone: "+18455550721", email: "ch@example.com" }).returning();
      return (await db.insert(schema.orders).values({ channel: "PHONE", status: "CONFIRMED", customerId: c.id, eventDate: "2026-12-03", pickupDate: "2026-12-04" }).returning())[0].id;
    };
    h.st = { runningLateButton: "delay", runningLateChannel: "text" };
    h.consent = false;
    expect(await sendRunningLate({ orderId: await fresh(), stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: true, message: "Emailed the customer." });
    expect(h.emails).toHaveLength(1);
    h.emails.length = 0;
    h.texts.length = 0;
    h.consent = true;
    h.st = { runningLateButton: "delay", runningLateChannel: "email" };
    expect(await sendRunningLate({ orderId: await fresh(), stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: true, message: "Emailed the customer." });
    expect(h.texts).toEqual([]);
    expect(h.emails).toHaveLength(1);
    h.emails.length = 0;
    h.st = { runningLateButton: "delay", runningLateChannel: "both" };
    expect(await sendRunningLate({ orderId: await fresh(), stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: true, message: "Texted and emailed the customer." });
    expect(h.texts).toHaveLength(1);
    expect(h.texts[0].email).toBeNull(); // the text path does not email too; the email goes once
    expect(h.emails).toHaveLength(1);
    h.st = { runningLateButton: "delay", runningLateChannel: "email" };
    expect(await sendRunningLate({ orderId: noEmailOrder, stop: "delivery", minutes: null, staff: driver, now: THU })).toEqual({ ok: false, message: "No email on this order." });
  });

  it("who: office only hides the button from drivers and refuses their tap", async () => {
    h.st = { runningLateButton: "delay", runningLateWho: "office" };
    expect(await runningLateButton(h.st, "delivery")).toBeNull();
    expect(await runningLateButton(h.st, "secretary")).toEqual({ minutes: null });
    expect(await sendRunningLate({ orderId, stop: "delivery", minutes: null, staff: driver, now: THU })).toMatchObject({ ok: false, message: expect.stringContaining("Only the office") });
  });

  it("never on Shabbos or Yom Tov; the Owner alert goes through the Owner alert routes (Off there to start)", async () => {
    h.st = { runningLateButton: "delay", runningLateMaxPerStop: "5" };
    expect(await sendRunningLate({ orderId, stop: "delivery", minutes: null, staff: driver, now: new Date("2026-12-05T17:00:00Z") })).toEqual({ ok: false, message: "Not sent: it is Shabbos or Yom Tov." });
    expect(h.texts).toEqual([]);
    expect((await sendRunningLate({ orderId, stop: "delivery", minutes: null, staff: driver, now: THU })).ok).toBe(true);
    expect(h.alerts[0]).toMatch(/^running_late: Running late on the delivery for order #/);
  });

  it("the Delivery screen: a driver can tap only on their own stop today; the button shows only while on", () => {
    const actions = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const fn = actions.slice(actions.indexOf("export async function runningLateAction"));
    expect(fn).toContain('if (staff.role === "delivery" && !isMyStop(full.order, stop, staff.userId))');
    expect(fn).toContain('if (staff.role === "delivery" && !isCurrentStopFor(full.order, stop)) return { ok: false, message: NOT_CURRENT_STOP };');
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("runningLate={runningLate} />");
    expect(readFileSync("src/app/admin/deliveries/StopActions.tsx", "utf8")).toContain("{runningLate && !done && (");
  });
});
