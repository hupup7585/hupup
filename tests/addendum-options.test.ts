import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check addenda 1 to 3 (Abraham, Dec 2, 2026, 10:45 to 10:50 PM ET), Other section: every switch and selector
   has all its choices shown with a note, the one on now and the default marked; custom values; where, when and who. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Size: async () => 500_000 }));

import { SETTING_DEFAULTS, clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";
import { SCOPABLE, checkScopes, mayChange, parseScopes, scoped, scopedValue } from "@/lib/setting-scope";
import { saveScopedSwitch, saveScopes } from "@/lib/setting-scope-save";
import { CHOICE_NOTES, choiceNote } from "@/lib/choice-notes";
import { configDef, configDefs, validateConfig } from "@/lib/config-registry";
import { catalogTextMessages, sendCatalogMessages } from "@/lib/catalog-send";
import { payBreakdownText, type PayBreakdown } from "@/lib/pay-breakdown";
import { joinInviteOnNow } from "@/lib/join-invite";

const set = async (k: string, v: string) => (await saveSetting(k as never, v as never), clearSettingsCache());
const items = [1, 2, 3].map((i) => ({ photo: `/api/catalog-photo/catalog/text/p${i}.jpg`, text: `Picture ${i}` }));

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await set("catalogTextItems", JSON.stringify(items));
});

describe("nothing set = exactly today", () => {
  it("every new setting starts blank, off or today's choice", () => {
    for (const [k, v] of Object.entries({ catalogTextMaxPictures: "", catalogJoinInviteWords: "", payBreakdownPickupWords: "", settingScopes: "", catalogTextMode: "series", catalogJoinInvite: "none", payBreakdownPickupLine: "kept", storageOldPhotoDays: "30", storageRawCopyDays: "90" })) expect((SETTING_DEFAULTS as Record<string, unknown>)[k]).toBe(v);
    expect(scoped({ catalogTextMode: "one_message", settingScopes: "" }, "catalogTextMode")).toBe("one_message");
  });
});

describe("every choice shows in Admin with a note, the one on now and the default marked", () => {
  it("All Settings lists each choice as its own option with its note and the On Now and Default marks", () => {
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    for (const mark of ["data-config-choices", "data-config-choice=", "choiceNote(d.key, c, d.label)", "On Now", "Default", "data-config-choice-notes", 'id="setting-scopes"']) expect(page).toContain(mark);
  });
  it("every choice of every selector in the whole system has a note (its own, or a plain one)", () => {
    for (const d of configDefs().filter((x) => x.type === "choice")) for (const c of d.choices ?? []) expect(choiceNote(d.key, c, d.label).length, `${d.key}:${c}`).toBeGreaterThan(5);
  });
  it("the Other section's selectors have their own note for every choice", () => {
    for (const k of Object.keys(CHOICE_NOTES)) {
      const d = configDef(k)!;
      expect(d.type).toBe("choice");
      expect([...(d.choices ?? [])].sort()).toEqual(Object.keys(CHOICE_NOTES[k]).sort());
    }
  });
  it("custom words are customer words (draft until the Owner approves the exact text) and are checked", () => {
    expect(configDef("catalogJoinInviteWords")!.wording).toBe(true);
    expect(configDef("payBreakdownPickupWords")!.wording).toBe(true);
    expect(validateConfig(configDef("payBreakdownPickupWords")!, "(pickup on {date})").ok).toBe(true);
    expect(validateConfig(configDef("payBreakdownPickupWords")!, "(pickup soon)").ok).toBe(false);
    expect(validateConfig(configDef("catalogJoinInviteWords")!, "Reply YES for deals").ok).toBe(false);
    expect(validateConfig(configDef("catalogTextMaxPictures")!, "11").ok).toBe(false);
    expect(validateConfig(configDef("catalogTextMaxPictures")!, "3").ok).toBe(true);
  });
});

describe("custom values and new choices work", () => {
  it("the most pictures, first text only and pictures only", async () => {
    await set("catalogTextMaxPictures", "2");
    expect(await catalogTextMessages("Hi")).toHaveLength(3);
    await set("catalogTextMode", "first_text_only");
    expect(await catalogTextMessages("Hi")).toEqual([{ body: "Hi", mediaUrls: [] }]);
    await set("catalogTextMode", "pictures_only");
    expect((await catalogTextMessages("Hi")).map((m) => m.body)).toEqual(["Picture 1", "Picture 2"]);
    await set("catalogTextMode", "series");
    await set("catalogTextMaxPictures", "");
  });
  it("the pickup date in the Owner's words", () => {
    const b = { days: [{ eventDate: "2026-12-10", pickupDate: "2026-12-11", lines: [] }], discounts: [], alreadyPaid: [], paidSoFarCents: 0, totalDueCents: 0 } as unknown as PayBreakdown;
    expect(payBreakdownText(b, undefined, "custom", "- picked up {date}").split("\n")[0]).toMatch(/^Thursday, December 10.* - picked up Friday, December 11/);
    expect(payBreakdownText(b, undefined, "custom", "")).toBe(payBreakdownText(b));
  });
  it("the invite in the Owner's words; '…_and_order' also turns on the invitation after an order", async () => {
    expect(await joinInviteOnNow()).toBe(false);
    await set("catalogJoinInvite", "separate_and_order");
    await set("catalogJoinInviteWords", "Reply JOIN for our offers.");
    expect(await joinInviteOnNow()).toBe(true);
    const sent: string[] = [];
    await sendCatalogMessages("Hi", async (b) => (sent.push(b), { sent: true }), { to: "+18455550199", channel: "text" });
    expect(sent.at(-1)).toBe("Reply JOIN for our offers.");
    await set("catalogJoinInvite", "none");
    await set("catalogJoinInviteWords", "");
  });
});

describe("where, when and who", () => {
  it("dates, channels and Shabbos: outside its scope a switch works as its default", () => {
    const s = { catalogTextMode: "one_message", settingScopes: JSON.stringify({ catalogTextMode: { from: "2026-12-10", to: "2026-12-20", channels: ["phone"], notOnRest: true } }) };
    const inside = { now: new Date("2026-12-15T17:00:00Z"), channel: "phone" as const, rest: false };
    expect(scoped(s, "catalogTextMode", inside)).toBe("one_message");
    expect(scoped(s, "catalogTextMode", { ...inside, now: new Date("2026-12-25T17:00:00Z") })).toBe("series");
    expect(scoped(s, "catalogTextMode", { ...inside, channel: "text" })).toBe("series");
    expect(scoped(s, "catalogTextMode", { ...inside, rest: true })).toBe("series");
  });
  it("a scope that would not work is refused; unknown switches and roles are dropped", () => {
    expect(checkScopes(JSON.stringify({ catalogTextMode: { from: "2026-12-20", to: "2026-12-10" } }))).toMatch(/before/);
    expect(checkScopes(JSON.stringify({ liveRefundsOn: {} }))).toMatch(/does not take/);
    expect(parseScopes(JSON.stringify({ catalogTextMode: { roles: ["owner", "secretary", "hacker"] } })).catalogTextMode.roles).toEqual(["secretary"]);
  });
  it("the Owner saves the scopes from All Settings (shows and saves)", async () => {
    const f = new FormData();
    f.set("sc_catalogTextMode_from", "2026-12-10");
    f.set("sc_catalogTextMode_ch_phone", "on");
    f.set("sc_catalogTextMode_rest", "on");
    f.set("sc_dashboardJobHealth_role_secretary", "on");
    expect(await saveScopes(1, f)).toEqual({ ok: true });
    clearSettingsCache();
    const sc = parseScopes((await getSettings()).settingScopes);
    expect(sc.catalogTextMode).toEqual({ from: "2026-12-10", channels: ["phone"], notOnRest: true });
    expect(sc.dashboardJobHealth).toEqual({ roles: ["secretary"] });
    expect(await scopedValue("catalogTextMode", { channel: "text" })).toBe("series");
  });
  it("a role the Owner ticked may change that switch on My Switches; others may not; words stay the Owner's", async () => {
    const s = (await getSettings()) as unknown as Record<string, unknown>;
    expect(mayChange(s, "dashboardJobHealth", "secretary")).toBe(true);
    expect(mayChange(s, "dashboardJobHealth", "delivery")).toBe(false);
    expect(await saveScopedSwitch({ userId: 2, role: "delivery" }, "dashboardJobHealth", "on")).toMatchObject({ ok: false });
    expect(await saveScopedSwitch({ userId: 2, role: "secretary" }, "dashboardJobHealth", "on")).toEqual({ ok: true });
    clearSettingsCache();
    expect((await getSettings()).dashboardJobHealth).toBe(true);
    expect(await saveScopedSwitch({ userId: 1, role: "owner" }, "liveRefundsOn", "on")).toMatchObject({ ok: false });
    expect(SCOPABLE.every((x) => configDef(x.key))).toBe(true);
  });
});
