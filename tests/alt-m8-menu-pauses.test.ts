import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* M8 alternative (Owner options, Dec 3, 2026). Decision kept: half-second plain pauses between menu lines. Already in
   Admin: a pause after one line (Phone screens, setLinePause) and the half pause for every menu (Phone timing,
   timerHalfPauseMs) — pinned here. Added: a pause length per menu (menuPauseMs), empty = half a second = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import twilio from "twilio";
import { loadPromptOverrides } from "@/lib/ivr/prompts";
import { _menuRunForTests, _setMenuPausesForTests } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { MENU_RUN_IDS, checkMenuPauses, parseMenuPauses } from "@/lib/ivr/menu-pauses";
import { LINE_PAUSES, setLinePause, EMPTY_EDITOR } from "@/lib/ivr/menu-editor";
import { PHONE_TIMERS } from "@/lib/ivr/timers";

const PARTS = ["catalog_texted", "pause", "catalog_back_to_menu", "pause", "catalog_bye"] as const;
const run = async (raw: unknown | undefined) => {
  const prompts = await loadPromptOverrides();
  if (raw !== undefined) _setMenuPausesForTests(prompts, raw);
  const vr = new twilio.twiml.VoiceResponse();
  const g = vr.gather({ numDigits: 1 });
  _menuRunForTests(g, prompts, "catalog_texted", PARTS);
  return vr.toString();
};
const pauses = (xml: string) => [...xml.matchAll(/<Play>[^<]*(pause-\d+ms\.wav|silence\/\d+)<\/Play>/g)].map((m) => m[1]).filter((p) => p !== "pause-300ms.wav"); // the gap before "Bye for now!" is its own timer

beforeAll(() => { process.env.PUBLIC_BASE_URL = "https://hupup.example"; });

describe("M8: pause length per menu", () => {
  it("what already exists stays: a pause per line (Phone screens) and the half pause for every menu (Phone timing)", () => {
    expect([...LINE_PAUSES]).toEqual([500, 750, 1000]);
    const e = setLinePause({ ...EMPTY_EDITOR, extra: { catalog_texted: [{ ref: "catalog_bye", on: true }] } }, { screen: "catalog_texted" }, 0, 750);
    expect(JSON.stringify(e)).toContain('"pause":750');
    expect(PHONE_TIMERS.find((t) => t.key === "timerHalfPauseMs")!.default).toBe(500);
  });

  it("starts empty (half a second in every menu, today) and is checked in Admin", () => {
    expect(SETTING_DEFAULTS.menuPauseMs).toBe("");
    const d = configDef("menuPauseMs")!;
    expect(d.mode).toBe("edit");
    expect(d.label).toContain("Phone screens");
    expect(checkMenuPauses("")).toBeNull();
    expect(checkMenuPauses('{"catalog_texted": 750}')).toBeNull();
    expect(checkMenuPauses('{"nope": 750}')).toMatch(/not a menu name/);
    expect(checkMenuPauses('{"catalog_texted": 50}')).toMatch(/milliseconds/);
    expect(parseMenuPauses('{"catalog_texted": 750, "x": "loud"}')).toEqual({ catalog_texted: 750 });
  });

  it("no entries: today's half-second pauses, byte for byte", async () => {
    const today = await run(undefined);
    expect(pauses(today).length).toBeGreaterThanOrEqual(2);
    expect(pauses(today).every((p) => p === "pause-500ms.wav")).toBe(true);
    expect(await run("")).toBe(today);
    expect(await run('{"instr_menu": 900}')).toBe(today); // another menu's length does not change this one
  });

  it("a length for this menu: every plain pause in it uses that length", async () => {
    const n = pauses(await run(undefined)).length;
    expect(pauses(await run('{"catalog_texted": 750}'))).toEqual(Array(n).fill("pause-750ms.wav"));
    expect(pauses(await run('{"catalog_texted": 1200}'))).toEqual(Array(n).fill("silence/1200"));
    // the menu ends: pauses outside it are today's again
    expect(pauses(await run(undefined))).toEqual(Array(n).fill("pause-500ms.wav"));
  });

  it("is read from the settings on every call step, and every menu name is known", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    const ids = [...new Set([...flow.matchAll(/menuRun\(g, ctx, "([a-z0-9_]+)"/g)].map((m) => m[1]))].sort();
    expect(ids).toEqual([...MENU_RUN_IDS].sort());
    expect(flow).toContain("MENU_PAUSE.set(prompts, parseMenuPauses(allSettings.menuPauseMs))");
  });
});
