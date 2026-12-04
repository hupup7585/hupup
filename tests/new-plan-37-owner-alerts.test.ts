import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 37 (Abraham, Dec 2, 2026): Messages and triggers > Owner alerts. For each alert: on or off, email,
   text or both, and which staff also get it; the number that gets info@ emails by text. Money alerts stay on and keep
   the email (R7). With nothing set every alert is one email to the Owner, exactly as today (R5). */
const h = vi.hoisted(() => ({ emails: [] as string[], texts: [] as string[], held: false, fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string) => (h.emails.push(to), { sent: true }),
  sendSms: async (to: string) => (h.texts.push(to), h.held ? { sent: false, blocked: "quiet_hours" } : h.fail ? { sent: false, error: "Twilio down" } : { sent: true }),
}));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { publishNow, undoNow } from "@/lib/setting-publish";
import { ALERTS_KEY, EMPTY_ALERTS, INFO_TEXT_PHONE_DEFAULT, OWNER_ALERT_LIST, applyAlertOp, infoTextPhone, loadAlerts, ownerAlertEmail, routeOf } from "@/lib/owner-alert-routes";

const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const save = async (v: unknown) => {
  await publishNow(ALERTS_KEY, JSON.stringify(v), null, "test");
  clearSettingsCache();
};

beforeEach(async () => {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, ALERTS_KEY));
  clearSettingsCache();
  h.emails = [];
  h.texts = [];
  h.held = false;
  h.fail = false;
  process.env.ADMIN_PHONE = "+18455550100";
});

describe("with nothing changed (R5)", () => {
  it("the setting is empty and every alert is one email to the Owner", async () => {
    expect(SETTING_DEFAULTS.ownerAlertRoutes).toBe("");
    expect(await loadAlerts()).toEqual(EMPTY_ALERTS);
    for (const a of OWNER_ALERT_LIST.filter((x) => !x.ownSwitch && !x.textOnly && !x.defaultOff)) {
      h.emails = [];
      expect((await ownerAlertEmail(a.id, "owner@example.com", "s", "b")).sent).toBe(true);
      expect(h.emails).toEqual(["owner@example.com"]);
    }
    expect(h.texts).toEqual([]);
    // O-09: a new alert that starts off sends nothing until the Owner turns it on
    h.emails = [];
    expect((await ownerAlertEmail("cancel_text", "owner@example.com", "s", "b")).sent).toBe(false);
    expect(h.emails).toEqual([]);
  });
  it("info@ texts still go to (845) 777-7585", async () => {
    expect(INFO_TEXT_PHONE_DEFAULT).toBe("+18457777585");
    expect(await infoTextPhone()).toBe("+18457777585");
  });
});

describe("the Owner's choices", () => {
  it("an alert can be turned off, sent by text, or both", async () => {
    let s = ok(applyAlertOp(EMPTY_ALERTS, { op: "set", id: "photo_storage", route: { on: false, via: "email", staff: [] } }));
    s = ok(applyAlertOp(s, { op: "set", id: "delivery_problem", route: { on: true, via: "text", staff: [] } }));
    s = ok(applyAlertOp(s, { op: "set", id: "job_failed", route: { on: true, via: "both", staff: [] } }));
    await save(s);
    expect((await ownerAlertEmail("photo_storage", "owner@example.com", "s", "b")).sent).toBe(false);
    await ownerAlertEmail("delivery_problem", "owner@example.com", "s", "b");
    expect(h.emails).toEqual([]);
    expect(h.texts).toEqual(["+18455550100"]);
    await ownerAlertEmail("job_failed", "owner@example.com", "s", "b");
    expect(h.emails).toEqual(["owner@example.com"]);
    expect(h.texts).toEqual(["+18455550100", "+18455550100"]);
  });
  it("money alerts stay on and keep the email, whatever is saved (R7)", async () => {
    const money = OWNER_ALERT_LIST.filter((a) => a.money).map((a) => a.id);
    expect(money).toEqual(expect.arrayContaining(["card_failed", "phone_payment_check", "card_blocked", "late_payment", "paid_wrong"]));
    for (const id of money) {
      const r = applyAlertOp(EMPTY_ALERTS, { op: "set", id, route: { on: false, via: "text", staff: [] } });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("always stays on");
      expect(routeOf({ routes: { [id]: { on: false, via: "text", staff: [] } }, infoTextPhone: "" }, id)).toEqual({ on: true, via: "both", staff: [] });
    }
  });
  it("the info@ number can be changed, and MORE then works only from it", async () => {
    await save(ok(applyAlertOp(EMPTY_ALERTS, { op: "infoPhone", phone: "+18455550123" })));
    expect(await infoTextPhone()).toBe("+18455550123");
    const inbox = readFileSync("src/lib/inbox.ts", "utf8");
    expect(inbox).toMatch(/infoTextPhone\(\)/);
    expect(inbox).toMatch(/"info_email_text"/);
  });
  it("undo brings the last alerts back (R6)", async () => {
    await save(ok(applyAlertOp(EMPTY_ALERTS, { op: "set", id: "locked", route: { on: false, via: "email", staff: [] } })));
    expect(routeOf(await loadAlerts(), "locked").on).toBe(false);
    await undoNow(ALERTS_KEY, null);
    clearSettingsCache();
    expect(routeOf(await loadAlerts(), "locked").on).toBe(true);
  });
  it("bad values are refused", () => {
    expect(configDef(ALERTS_KEY)?.mode).toBe("edit");
    expect(validateConfig(configDef(ALERTS_KEY)!, "{not json").ok).toBe(false);
    expect(validateConfig(configDef(ALERTS_KEY)!, "").ok).toBe(true);
  });
});

describe("audit (Dec 2, 2026)", () => {
  it("text only, but no Owner cell set: the email still goes, so the alert is never lost", async () => {
    delete process.env.ADMIN_PHONE;
    await save(ok(applyAlertOp(EMPTY_ALERTS, { op: "set", id: "delivery_problem", route: { on: true, via: "text", staff: [] } })));
    expect((await ownerAlertEmail("delivery_problem", "owner@example.com", "s", "b")).sent).toBe(true);
    expect(h.texts).toEqual([]);
    expect(h.emails).toEqual(["owner@example.com"]);
  });
  it("audit Dec 4 (Other): text only, held over Shabbos (it goes by itself after): no extra email; a failed text still emails", async () => {
    await save(ok(applyAlertOp(EMPTY_ALERTS, { op: "set", id: "delivery_problem", route: { on: true, via: "text", staff: [] } })));
    h.held = true;
    expect((await ownerAlertEmail("delivery_problem", "owner@example.com", "s", "b")).sent).toBe(true);
    expect(h.texts).toEqual(["+18455550100"]);
    expect(h.emails).toEqual([]);
    h.held = false;
    h.fail = true;
    h.texts = [];
    expect((await ownerAlertEmail("delivery_problem", "owner@example.com", "s", "b")).sent).toBe(true);
    expect(h.emails).toEqual(["owner@example.com"]);
  });
  it("staff who are no longer active get nothing", async () => {
    const [a] = await db.insert(schema.adminUsers).values({ name: "Gone", phone: "+18455550177", email: "gone@example.com", role: "secretary", active: false } as never).returning();
    const [b] = await db.insert(schema.adminUsers).values({ name: "Here", phone: "+18455550178", email: "here@example.com", role: "secretary", active: true } as never).returning();
    await save(ok(applyAlertOp(EMPTY_ALERTS, { op: "set", id: "job_failed", route: { on: true, via: "both", staff: [a.id, b.id] } })));
    await ownerAlertEmail("job_failed", "owner@example.com", "s", "b");
    expect(h.emails).toEqual(["owner@example.com", "here@example.com"]);
    expect(h.texts).toEqual(["+18455550100", "+18455550178"]);
  });
});

describe("wired in", () => {
  it("today's alert emails go through the Owner alert routes", () => {
    for (const [f, id] of [["src/lib/delivery-stages.ts", "delivery_problem"], ["src/lib/jobs.ts", "job_failed"], ["src/lib/units.ts", "equipment_conflict"], ["src/lib/orders.ts", "paid_wrong"], ["src/lib/late-payment.ts", "late_payment"], ["src/lib/ivr/flow.ts", "card_failed"]] as const)
      expect(readFileSync(f, "utf8")).toContain(`ownerAlertEmail("${id}"`);
  });
  it("the Owner alerts tab is Owner-only and has Undo", () => {
    const page = readFileSync("src/app/admin/(app)/message-triggers/page.tsx", "utf8");
    expect(page).toContain('{ id: "alerts", label: "Owner Alerts" }');
    const tab = readFileSync("src/app/admin/(app)/message-triggers/AlertsTab.tsx", "utf8");
    expect(tab).toContain("Undo the Last Change");
    expect(readFileSync("src/app/admin/(app)/message-triggers/actions.ts", "utf8")).toMatch(/requireOwner/);
  });
});

describe("every alert on the list is really sent (Dec 2 audit)", () => {
  it("each alert without its own page or text-only number is sent through the routes somewhere", async () => {
    const { execSync } = await import("node:child_process");
    const { OWNER_ALERT_LIST } = await import("@/lib/owner-alert-routes");
    const sent = execSync(`grep -rhoE 'ownerAlertEmail\\("[a-z_]+"' src`, { encoding: "utf8" });
    for (const a of OWNER_ALERT_LIST) if (!a.ownSwitch && !a.textOnly) expect(sent, a.id).toContain(`ownerAlertEmail("${a.id}"`);
  });
});
