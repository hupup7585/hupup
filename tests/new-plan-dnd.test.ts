import { describe, expect, it } from "vitest";
import { dndPhones, ringListFor } from "@/lib/ivr/routing";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

/* New plan (Rental spec 10.2, checklist #9, Dec 3, 2026): Do Not Disturb per staff phone; empty = today. */
const base = { ...(SETTING_DEFAULTS as Record<string, unknown>), operatorTargets: "Avi | (845) 555-9201 | 20\nLeah | (845) 555-9202 | 20", ringTargets4: "Avi | (845) 555-9201 | 20\nLeah | (845) 555-9202 | 20" } as never;

describe("Do Not Disturb", () => {
  it("off by default: every phone rings, as today", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).staffDndPhones).toBe("");
    expect((SETTING_DEFAULTS as Record<string, unknown>).staffDndWho).toBe("owner");
    expect(ringListFor(base, "4").targets.map((t) => t.label)).toEqual(["Avi", "Leah"]);
  });
  it("a phone on the list is never rung, on its own line and on the operator list", () => {
    const s = { ...(base as object), staffDndPhones: "845-555-9201" } as never;
    expect(ringListFor(s, "4").targets.map((t) => t.label)).toEqual(["Leah"]);
    expect(ringListFor(s, "0").targets.map((t) => t.label)).toEqual(["Leah"]);
  });
  it("everyone on the list: no one to ring (the caller goes to voicemail, as with an empty list)", () => {
    const s = { ...(base as object), staffDndPhones: "(845) 555-9201\n(845) 555-9202" } as never;
    expect(ringListFor(s, "4").targets).toEqual([]);
  });
  it("numbers are read however they are typed", () => {
    expect([...dndPhones({ staffDndPhones: "8455559201, +1 (845) 555-9202" })]).toEqual(["+18455559201", "+18455559202"]);
  });
  it("Admin settings check the numbers and offer both choices of who may change it", () => {
    expect(validateConfig(configDef("staffDndPhones")!, "(845) 555-9201").ok).toBe(true);
    expect(validateConfig(configDef("staffDndPhones")!, "12345").ok).toBe(false);
    expect(configDef("staffDndWho")?.choices).toEqual(["owner", "staff"]);
  });
});
