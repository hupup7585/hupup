import { describe, expect, it, vi } from "vitest";

/* O8 (Phase 1): the Secretary only from allowed internet addresses; blank = today; the Owner and drivers never blocked. */
const h = vi.hoisted(() => ({ ip: "198.51.100.9" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": `${h.ip}, 10.0.0.1` }), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { checkIpList, ipAllowed, parseIpList, requestIp, staffIpOk } from "@/lib/ip-allow";

const set = async (v: string) => (await saveSetting("adminIpAllowList" as never, v as never), clearSettingsCache());

describe("O8 Admin internet address list", () => {
  it("blank by default; All Settings refuses a wrong address", () => {
    expect(SETTING_DEFAULTS.adminIpAllowList).toBe("");
    const d = configDef("adminIpAllowList")!;
    expect(d.rule!("203.0.113.7\n203.0.113.*")).toBeNull();
    expect(checkIpList("office wifi")).toBeTruthy();
    // audit Dec 3, 2026
    for (const bad of ["face", "abc", "300.1.1.1", "203.0.113", "1.2.3.4.5"]) expect(checkIpList(bad), bad).toBeTruthy();
    for (const ok of ["203.0.113.7", "203.0.113.*", "10.*", "2001:db8::1", "2001:db8:*", "::1"]) expect(checkIpList(ok), ok).toBeNull();
  });
  it("matching: exact, network with *, the first forwarded address", () => {
    expect(ipAllowed("203.0.113.7", parseIpList("203.0.113.7"))).toBe(true);
    expect(ipAllowed("203.0.113.99", parseIpList("203.0.113.*"))).toBe(true);
    expect(ipAllowed("203.0.114.1", parseIpList("203.0.113.*"))).toBe(false);
    expect(ipAllowed(null, parseIpList("203.0.113.7"))).toBe(false);
    expect(ipAllowed(null, [])).toBe(true);
    expect(requestIp(new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBe("1.2.3.4");
  });
  it("blank: everyone as today; with a list: only the Secretary is limited; IP_LIST_OFF=1 lifts it", async () => {
    expect(await staffIpOk("secretary")).toBe(true);
    await set("203.0.113.*");
    expect(await staffIpOk("secretary")).toBe(false);
    expect(await staffIpOk("owner")).toBe(true);
    expect(await staffIpOk("delivery")).toBe(true);
    expect(await staffIpOk("secretary", { IP_LIST_OFF: "1" })).toBe(true);
    h.ip = "203.0.113.20";
    expect(await staffIpOk("secretary")).toBe(true);
    await set("");
  });
});
