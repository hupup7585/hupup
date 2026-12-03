import { choiceInfo } from "@/lib/choice-info";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * DEEP CHECK addenda 1-3 (Abraham via Hark, Dec 2, 2026, 10:45-10:50 PM ET): every setting in the system offers every
 * kind of option (its own choices and value; where: channel, category, item, customer, order; when: dates, weekdays,
 * times, Shabbos and Yom Tov; who may change it), every choice shows in Admin with a label and a note, the one on now
 * and the default are marked, and each option saves. Defaults = today; Abraham's decisions stay as set.
 */
const h = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }),
  requireStaff: async () => ({ userId: null, role: h.role, name: "Staff" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw Object.assign(new Error("REDIRECT"), { url: u });
  },
}));

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { SETTING_DEFAULTS, getBaseSettings, getSettings, rawSetting, saveSetting } from "@/lib/settings";
import { configDef, configDefs } from "@/lib/config-registry";
import { CHOICE_NOTES } from "@/lib/choice-notes";
import { DEEP_CHECK_KEYS, NO_LAYER_KEYS, checkLayers, isMoneyKey, layerAllowed, layerNow, matches, mayChange, resolveValue, withLayerCtx, type LayerNow } from "@/lib/option-layers";
import { copyWebsiteRulesAction } from "@/app/admin/(app)/config/options-actions";
import { effectiveValueFrom, parseOptionRules } from "@/lib/setting-options";
import { parseChangeRoles } from "@/lib/setting-change-roles";

const N = (o: Partial<LayerNow> = {}): LayerNow => ({ date: "2026-12-03", day: 4, time: "12:00", shabbos: false, ...o });
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const redirected = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return String((e as { url?: string }).url ?? e);
  }
  return "";
};
afterEach(() => {
  h.role = "owner";
});

describe("every setting is covered", () => {
  it("the deep check list is complete and every key exists", () => {
    const src = readFileSync("src/lib/settings.ts", "utf8");
    const marked = [...src.matchAll(/^\s+([a-zA-Z0-9]+): [^\n]*\/\/[^\n]*(?:W-\d{2}|WB-\d{2}|[Dd]eep check W)/gm)].map((m) => m[1]).filter((k) => k !== "optionLayers");
    for (const k of marked) expect(DEEP_CHECK_KEYS, k).toContain(k);
    for (const k of DEEP_CHECK_KEYS) expect(k in SETTING_DEFAULTS || configDef(k) !== null, k).toBe(true);
  });
  it("every selector in the system and every website switch has a label and a one-line note for each choice", () => {
    // since live's CHOICE_INFO (Dec 3, 2026): selectors through choiceInfo (one list for all sections); on/off switches
    // here only for the website's own groups (other sections keep theirs)
    const missing: string[] = [];
    for (const d of configDefs()) {
      if (d.mode === "locked" || (d.type !== "bool" && d.type !== "choice")) continue;
      if (d.type === "choice") {
        for (const c of d.choices ?? []) if (!choiceInfo(d.key, c).label || !choiceInfo(d.key, c).note) missing.push(`${d.key}:${c}`);
        continue;
      }
      if (!/^Website/.test(d.group ?? "")) continue;
      for (const c of ["on", "off"]) if (!CHOICE_NOTES[d.key]?.[c]?.label || !CHOICE_NOTES[d.key]?.[c]?.note) missing.push(`${d.key}:${c}`);
    }
    expect(missing).toEqual([]);
  });
  it("notes have no capitals-only words and no unknown choices", () => {
    for (const [k, notes] of Object.entries(CHOICE_NOTES)) {
      const d = configDef(k);
      expect(d, k).not.toBeNull();
      const choices = d!.type === "bool" ? ["on", "off"] : (d!.choices ?? []);
      for (const c of Object.keys(notes)) expect(choices, `${k}:${c}`).toContain(c);
      for (const n of Object.values(notes)) expect(`${n.label} ${n.note}`.replace(/\b(STOP|HELP|START|UNSTOP|JOIN)\b/g, ""), k).not.toMatch(/\b[A-Z]{4,}\b/); // the texting keywords stay in capitals (style guide)
    }
  });
  it("every editable setting and every page switch offers the extra options; safety-phrase switches never", () => {
    const allowed = configDefs().filter((d) => layerAllowed(d.key, d));
    expect(allowed.length).toBeGreaterThan(300);
    for (const k of ["liveRefundsOn", "solaPhonePayOn", "callRecording", "optionLayers"]) expect(layerAllowed(k, configDef(k)), k).toBe(false);
    expect(configDefs().filter((d) => d.mode === "locked").every((d) => !layerAllowed(d.key, d))).toBe(true);
    expect(NO_LAYER_KEYS.has("sensitiveSwitchGuard")).toBe(true);
  });
});

describe("where and when (rules)", () => {
  it("each condition, alone", () => {
    expect(matches({}, {}, N())).toBe(true);
    expect(matches({ channels: ["website"] }, { channel: "website" }, N())).toBe(true);
    expect(matches({ channels: ["website"] }, { channel: "phone" }, N())).toBe(false);
    expect(matches({ channels: ["admin"] }, {}, N())).toBe(false);
    expect(matches({ categories: [3] }, { categoryId: 3 }, N())).toBe(true);
    expect(matches({ items: [7] }, { itemId: 8 }, N())).toBe(false);
    expect(matches({ customers: [10001] }, { customerId: 10001 }, N())).toBe(true);
    expect(matches({ orders: [11001] }, { orderId: 11002 }, N())).toBe(false);
    expect(matches({ from: "2026-12-01", to: "2026-12-31" }, {}, N())).toBe(true);
    expect(matches({ from: "2026-12-04" }, {}, N())).toBe(false);
    expect(matches({ to: "2026-12-02" }, {}, N())).toBe(false);
    expect(matches({ days: [4, 5] }, {}, N())).toBe(true);
    expect(matches({ days: [6] }, {}, N())).toBe(false);
    expect(matches({ start: "09:00", end: "17:00" }, {}, N())).toBe(true);
    expect(matches({ start: "22:00", end: "06:00" }, {}, N({ time: "23:30" }))).toBe(true); // past midnight
    expect(matches({ start: "22:00", end: "06:00" }, {}, N())).toBe(false);
    expect(matches({ shabbos: "only" }, {}, N({ shabbos: true }))).toBe(true);
    expect(matches({ shabbos: "only" }, {}, N())).toBe(false);
    expect(matches({ shabbos: "never" }, {}, N({ shabbos: true }))).toBe(false);
  });
  it("combinations, first match wins, none = the setting's own value", () => {
    const layer = { rules: [{ when: { channels: ["phone" as const], days: [5] }, value: "a" }, { when: { channels: ["phone" as const] }, value: "b" }] };
    expect(resolveValue("own", layer, { channel: "phone" }, N({ day: 5 }))).toBe("a");
    expect(resolveValue("own", layer, { channel: "phone" }, N())).toBe("b");
    expect(resolveValue("own", layer, { channel: "website" }, N())).toBe("own");
    expect(resolveValue("own", undefined, {}, N())).toBe("own");
  });
  it("business time zone for dates and times", () => {
    expect(layerNow(new Date("2026-12-04T03:30:00Z"), false)).toEqual({ date: "2026-12-03", day: 4, time: "22:30", shabbos: false });
  });
});

describe("checks", () => {
  const cv = (key: string, value: unknown) => (key === "websiteHoldMinutes" && !/^\d+$/.test(String(value)) ? "whole minutes" : null);
  it("refuses what cannot work", () => {
    expect(checkLayers("", cv)).toBeNull();
    expect(checkLayers("x", cv)).toMatch(/not readable/);
    expect(checkLayers(JSON.stringify({ nope: { rules: [] } }), cv)).toMatch(/no extra options/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { channels: ["fax"] }, value: true }] } }), cv)).toMatch(/channels/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { from: "12/24/2026" }, value: true }] } }), cv)).toMatch(/2026-12-24/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { from: "2026-12-10", to: "2026-12-01" }, value: true }] } }), cv)).toMatch(/after the end/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { start: "9am", end: "17:00" }, value: true }] } }), cv)).toMatch(/18:30/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { start: "09:00" }, value: true }] } }), cv)).toMatch(/both/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { days: [7] }, value: true }] } }), cv)).toMatch(/Shabbos/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { rules: [{ when: { items: ["a"] }, value: true }] } }), cv)).toMatch(/numbers/);
    expect(checkLayers(JSON.stringify({ websiteHoldMinutes: { rules: [{ when: {}, value: "ten" }] } }), cv)).toMatch(/whole minutes/);
    expect(checkLayers(JSON.stringify({ websiteHoldMinutes: { editRoles: ["owner", "secretary"] } }), cv)).toMatch(/only the Owner/);
    expect(checkLayers(JSON.stringify({ siteVisitsOn: { editRoles: ["owner", "secretary"], rules: [{ when: { channels: ["website"], shabbos: "never" }, value: true }] } }), cv)).toBeNull();
  });
  it("money settings stay Owner only; others only for chosen roles", () => {
    expect(isMoneyKey("websiteHoldMinutes")).toBe(true);
    expect(isMoneyKey("depositOn")).toBe(true);
    expect(isMoneyKey("siteVisitsOn")).toBe(false);
    expect(mayChange("siteVisitsOn", "owner", {})).toBe(true);
    expect(mayChange("siteVisitsOn", "secretary", {})).toBe(false);
    expect(mayChange("siteVisitsOn", "secretary", { siteVisitsOn: { editRoles: ["owner", "secretary"] } })).toBe(true);
    expect(mayChange("depositOn", "secretary", { depositOn: { editRoles: ["owner", "secretary"] } })).toBe(false);
  });
});

describe("saving and using (whole system): the website rules move onto Admin's one Options screen", () => {
  it("default: no rules, the settings in force are the saved values, and nothing to copy", async () => {
    expect(await rawSetting("optionLayers")).toBe("");
    expect(await getSettings()).toEqual(await getBaseSettings());
    expect(await redirected(copyWebsiteRulesAction())).toContain(encodeURIComponent("Copied 0 rules"));
  });
  it("a saved website rule keeps working until copied; the copy moves it (once), keeps the old rules, and carries who may change it", async () => {
    const layers = { siteVisitsOn: { editRoles: ["owner", "secretary"], rules: [{ when: { start: "00:00", end: "23:59" }, value: true }] }, depositOn: { editRoles: ["owner", "secretary"] } };
    await saveSetting("optionLayers" as never, JSON.stringify(layers) as never);
    expect((await getSettings()).siteVisitsOn).toBe(true); // still the website's own layer (no channel: the test runner has no request context)
    const url = await redirected(copyWebsiteRulesAction());
    expect(decodeURIComponent(url)).toContain("Copied 1 rule to the Options screen.");
    const copied = parseOptionRules(await rawSetting("optionRules"));
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ id: "web-siteVisitsOn-1", key: "siteVisitsOn", value: true, on: true, hours: { from: "00:00", to: "23:59" } });
    expect(copied[0].channels).toBeUndefined();
    expect(JSON.parse(String(await rawSetting("optionLayers")))).toEqual(layers); // nothing deleted
    const { db, schema } = await import("@/lib/db");
    const logged = (await db.select().from(schema.auditLog)).filter((x) => x.action === "settings.website_rules_copied");
    expect(logged.at(-1)?.after).toMatchObject({ added: 1, roles: ["siteVisitsOn"] });
    expect(parseChangeRoles(await rawSetting("settingChangeRoles"))).toEqual({ siteVisitsOn: ["secretary"] }); // money stays Owner only
    // applied once, by the Options screen now: the website's own layer skips the copied rule
    expect((await getBaseSettings()).siteVisitsOn).toBe(true); // Admin's list applies its time-only rules in the saved values
    expect(effectiveValueFrom(await rawSetting("optionRules"), "siteVisitsOn", false, { channel: "website", at: new Date("2026-12-08T12:00:00-05:00") })).toBe(true);
    // copying again adds nothing
    expect(decodeURIComponent(await redirected(copyWebsiteRulesAction()))).toContain("Copied 0 rules");
    expect(parseOptionRules(await rawSetting("optionRules"))).toHaveLength(1);
    await saveSetting("optionLayers" as never, "" as never);
    await saveSetting("optionRules" as never, "[]" as never);
    await saveSetting("settingChangeRoles" as never, "{}" as never);
  });
  it("the old staff page and its link go to My Settings", () => {
    expect(readFileSync("next.config.ts", "utf8")).toContain('{ source: "/admin/account/settings", destination: "/admin/my-settings"');
    expect(readFileSync("src/app/admin/(app)/account/page.tsx", "utf8")).not.toContain("/admin/account/settings");
  });
});

describe("Admin shows every choice and option", () => {
  it("All Settings: each choice with label and note, On Now and Default marked, the extra options right there", async () => {
    const Page = (await import("@/app/admin/(app)/config/page")).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    for (const d of configDefs()) {
      if (d.mode === "locked" || (d.type !== "bool" && d.type !== "choice")) continue;
      expect(html, d.key).toContain(`data-choice-list="${d.key}"`);
      const shown = d.type === "choice" ? (d.choices ?? []).map((c) => choiceInfo(d.key, c)) : Object.values(CHOICE_NOTES[d.key] ?? {});
      for (const n of shown) expect(html, d.key).toContain(n.note.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;"));
    }
    for (const d of configDefs().filter((x) => layerAllowed(x.key, x))) expect(html, d.key).toContain(`data-options-panel="${d.key}"`);
    // the decided default is marked, and the choice on now
    const block = html.slice(html.indexOf('data-choice-list="emailHoldRestOn"'));
    expect(block.slice(0, block.indexOf("</fieldset>"))).toMatch(/data-choice="on"[^]*On Now[^]*Default/);
    // money settings say Owner only
    const hold = html.slice(html.indexOf('data-options-panel="websiteHoldMinutes"'));
    expect(hold.slice(0, 600)).toContain("data-owner-only");
  });
});
