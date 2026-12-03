import { describe, expect, it, vi } from "vitest";
import { checkUptime } from "../cloudflare/scheduler-worker.js";

/* O20 uptime alerts (Website-First p9 §14; Complete Rental System p16): one email when the website stops answering
 * twice in a row, one when it is back; nothing unless the Admin switch is on and the Worker has its email keys. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

function rig(opts: { up: boolean[]; alerts?: boolean }) {
  const mem = new Map<string, string>();
  const mails: { subject: string }[] = [];
  let checks = 0;
  const deps = {
    fetch: async (url: string, init?: RequestInit) => {
      if (url.includes("resend")) return (mails.push(JSON.parse(String(init?.body))), new Response("{}", { status: 200 }));
      const up = opts.up[Math.min(checks++, opts.up.length - 1)];
      if (!up) throw new Error("timeout");
      return Response.json({ ok: true, database: "up", uptimeAlerts: opts.alerts ?? true });
    },
    store: { get: async (n: string) => mem.get(n) ?? null, set: async (n: string, v: string) => void mem.set(n, v), del: async (n: string) => void mem.delete(n) },
    wait: async () => undefined,
    now: () => new Date("2026-12-03T15:00:00Z"),
  };
  return { deps, mails, mem, set: (up: boolean[]) => ((opts.up = up), (checks = 0)) };
}
const ENV = { SITE_URL: "https://hupup.example", RESEND_API_KEY: "re_x", ALERT_EMAIL: "owner@example.com", EMAIL_FROM: "Hup Up Attractions <a@example.com>" };

describe("O20 uptime alerts", () => {
  it("one failed check alone is not an outage (the second try answers)", async () => {
    const r = rig({ up: [false, true] });
    expect(await checkUptime(ENV, r.deps)).toMatchObject({ state: "up" });
    expect(r.mails).toEqual([]);
  });
  it("down twice in a row: one email, not repeated every 5 minutes; one email when it is back", async () => {
    const r = rig({ up: [true] });
    await checkUptime(ENV, r.deps); // learns that alerts are on
    r.set([false, false]);
    expect(await checkUptime(ENV, r.deps)).toMatchObject({ state: "down", alerted: true });
    r.set([false, false]);
    expect(await checkUptime(ENV, r.deps)).toMatchObject({ state: "still down", alerted: false });
    r.set([true]);
    expect(await checkUptime(ENV, r.deps)).toMatchObject({ state: "back", alerted: true });
    expect(r.mails.map((m) => m.subject)).toEqual(["Hup Up Attractions: the website is not answering", "Hup Up Attractions: the website is back"]);
  });
  it("switch off in Admin, or the Worker keys missing: no email at all", async () => {
    const off = rig({ up: [true], alerts: false });
    await checkUptime(ENV, off.deps);
    off.set([false, false]);
    expect(await checkUptime(ENV, off.deps)).toMatchObject({ state: "down", alerted: false });
    const nokeys = rig({ up: [true] });
    await checkUptime({ SITE_URL: ENV.SITE_URL }, nokeys.deps);
    nokeys.set([false, false]);
    await checkUptime({ SITE_URL: ENV.SITE_URL }, nokeys.deps);
    expect([...off.mails, ...nokeys.mails]).toEqual([]);
  });
  it("the health page says whether the switch is on (off by default) and shows no data", async () => {
    const { GET } = await import("@/app/api/health/route");
    expect(await (await GET()).json()).toEqual({ ok: true, database: "up", uptimeAlerts: false });
    const { saveSetting, clearSettingsCache, SETTING_DEFAULTS } = await import("@/lib/settings");
    expect(SETTING_DEFAULTS.uptimeAlertsOn).toBe(false);
    await saveSetting("uptimeAlertsOn", true);
    clearSettingsCache();
    expect(await (await GET()).json()).toEqual({ ok: true, database: "up", uptimeAlerts: true });
  });
});
