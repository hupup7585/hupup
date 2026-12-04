import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #9, VIP caller list (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): listed numbers skip the main
 * menu and ring a staff line. Off by default; no new words. Simulated calls through handleVoice.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { vipRoute } from "@/lib/ivr/vip-callers";

const VIP = "+18455550909";
const call = (sid: string, from: string, q: Record<string, string> = { first: "1" }) => handleVoice({ action: "menu", query: new URLSearchParams(q), body: { CallSid: sid }, callSid: sid, from });
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("idea #9: VIP callers", () => {
  it("is off with an empty list, customer service, the main menu when closed", () => {
    expect(SETTING_DEFAULTS.phoneVipAction).toBe("off");
    expect(SETTING_DEFAULTS.phoneVipCallers).toBe("");
    expect(SETTING_DEFAULTS.phoneVipLine).toBe("4");
    expect(SETTING_DEFAULTS.phoneVipWhenClosed).toBe("menu");
  });

  it("matching: exact numbers in any format, patterns, never withheld; off = nobody", async () => {
    const s = { ...((await getSettings()) as Record<string, unknown>), phoneVipAction: "ring", phoneVipWhenClosed: "ring", phoneVipCallers: "(845) 555-0909 | Test VIP\n+1845777****\nwithheld" };
    expect(vipRoute(VIP, s)).toMatchObject({ k: "4", greet: false, rule: { note: "Test VIP" } });
    expect(vipRoute("+18457771234", s)?.k).toBe("4");
    expect(vipRoute("+18455550000", s)).toBeNull();
    expect(vipRoute("anonymous", s)).toBeNull();
    expect(vipRoute(VIP, { ...s, phoneVipAction: "off" })).toBeNull();
    expect(vipRoute(VIP, { ...s, phoneVipAction: "greeting_ring", phoneVipLine: "8" })).toMatchObject({ k: "8", greet: true });
    expect(vipRoute(VIP, { ...s, phoneVipLine: "9" })?.k).toBe("4"); // not a staff line: customer service
  });

  it("the line closed: the main menu as usual (or ring anyway)", async () => {
    const s = { ...((await getSettings()) as Record<string, unknown>), phoneVipAction: "ring", phoneVipCallers: VIP };
    const night = new Date("2026-12-08T08:00:00Z"); // Tuesday 3 AM Eastern
    expect(vipRoute(VIP, s, night)).toBeNull();
    expect(vipRoute(VIP, { ...s, phoneVipWhenClosed: "ring" }, night)?.k).toBe("4");
  });

  it("simulated call, off: the VIP number hears the main menu (today)", async () => {
    await set("phoneVipCallers", VIP);
    await set("phoneVipAction", "off");
    const xml = await call("CAvip1", VIP);
    expect(xml).toContain("menu-choice");
    expect(xml).not.toMatch(/\/api\/voice\/ring\?k=/);
  });

  it("simulated call, on: straight to the staff line; with the greeting option, the greeting first", async () => {
    await set("phoneVipWhenClosed", "ring");
    await set("phoneVipAction", "ring");
    const xml = await call("CAvip2", VIP);
    expect(xml).toMatch(/<Redirect method="POST">[^<]*\/api\/voice\/ring\?k=4<\/Redirect>/);
    expect(xml).not.toContain(PROMPTS.greeting.text);
    await set("phoneVipAction", "greeting_ring");
    const g = await call("CAvip3", VIP);
    expect(g).toContain(PROMPTS.greeting.text);
    expect(g).toMatch(/ring\?k=4/);
    // the greeting already played before the recording notice: not twice
    expect(await call("CAvip4", VIP, { first: "1", gr: "1" })).not.toContain(PROMPTS.greeting.text);
  });

  it("simulated call, on: other numbers and later menu plays are unchanged", async () => {
    expect(await call("CAvip5", "+18455550000")).toContain("menu-choice");
    expect(await call("CAvip6", VIP, {})).toContain("menu-choice"); // only the first play of the call
    await set("phoneVipAction", "off");
    await set("phoneVipWhenClosed", "menu");
    await set("phoneVipCallers", "");
  });
});
