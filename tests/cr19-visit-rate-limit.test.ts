import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Main CR-19 (Dec 3, 2026): /api/visit had no limit, so anyone could inflate the daily visit numbers. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { countVisit, visitAllowed, visitLimitFrom, visitTotals } from "@/lib/site-visits";

const at = new Date("2026-12-10T15:10:00Z");

describe("visit counter: per-address hourly limit", () => {
  it("60 an hour by default, editable in Admin (1 to 1000)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteVisitsPerIpHour).toBe("60");
    expect(visitLimitFrom({})).toBe(60);
    expect(visitLimitFrom({ siteVisitsPerIpHour: "5" })).toBe(5);
    expect(visitLimitFrom({ siteVisitsPerIpHour: "0" })).toBe(60);
    expect(visitLimitFrom({ siteVisitsPerIpHour: "abc" })).toBe(60);
  });
  it("one address: counted up to the limit, then not; the next hour counts again; other addresses are not affected", () => {
    for (let i = 0; i < 3; i++) expect(visitAllowed("203.0.113.9", 3, at)).toBe(true);
    expect(visitAllowed("203.0.113.9", 3, at)).toBe(false);
    expect(visitAllowed("198.51.100.4", 3, at)).toBe(true);
    expect(visitAllowed("203.0.113.9", 3, new Date(at.getTime() + 3_600_000))).toBe(true);
    expect(visitAllowed(null, 3, at)).toBe(true); // no address known: counted as before
  });
  it("page map and tap counts have their own hourly limit, so they never use up the plain counts' (audit Dec 4)", () => {
    const ip = "203.0.113.50";
    for (let i = 0; i < 3; i++) expect(visitAllowed(ip, 3, at, "detail")).toBe(true);
    expect(visitAllowed(ip, 3, at, "detail")).toBe(false);
    for (let i = 0; i < 3; i++) expect(visitAllowed(ip, 3, at)).toBe(true);
    expect(visitAllowed(ip, 3, at)).toBe(false);
  });
  it("the daily totals stop growing past the limit (switch on, live site)", async () => {
    await saveSetting("siteVisitsOn" as never, true as never);
    await saveSetting("siteVisitsPerIpHour" as never, "2" as never);
    const ip = "192.0.2.77";
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await countVisit("view", { live: true, ip, now: at }));
    expect(results).toEqual([true, true, false, false, false]);
    expect((await visitTotals(1, at)).view).toBe(2);
  });
  it("the route passes the address; the address is never saved (only a one-way code, in memory)", () => {
    expect(readFileSync("src/app/api/visit/route.ts", "utf8")).toContain("countVisit(k, { ip: requestIp(req.headers) })");
    const lib = readFileSync("src/lib/site-visits.ts", "utf8");
    expect(lib).toContain('createHash("sha256")');
    expect(lib).not.toMatch(/insert\([^)]*\)[\s\S]{0,200}ip:/);
  });
});

describe("visit counter: only website pages", () => {
  it("Admin and a customer's private links (pay, paid, invoice, unsubscribe) are never counted", () => {
    const src = readFileSync("src/components/site/VisitBeacon.tsx", "utf8");
    expect(src).toContain("/^\\/(admin|pay|paid|invoice|unsubscribe)(\\/|$)/");
    const skip = (p: string) => /^\/(admin|pay|paid|invoice|unsubscribe)(\/|$)/.test(p);
    for (const p of ["/admin", "/admin/orders", "/pay/123", "/paid", "/invoice/9", "/unsubscribe/x"]) expect(skip(p)).toBe(true);
    for (const p of ["/", "/faq", "/payments-info", "/p/party-tips", "/rentals/x"]) expect(skip(p)).toBe(false);
  });
});
