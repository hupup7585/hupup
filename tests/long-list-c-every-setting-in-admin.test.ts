import { describe, expect, it } from "vitest";
import { configDefs } from "@/lib/config-registry";

/**
 * Long list item C (Abraham, Dec 2, 2026): every rule, setting, price, wording and status can be changed in Admin.
 * Each setting is either editable on the All settings list ("edit"), edited on its own Admin page ("page"), or locked on
 * purpose with a stated reason (filled in by the system, not in use, protected, or waiting for Abraham's approval).
 * A new setting added without an Admin entry falls back to "No entry in the settings list yet" and fails here.
 */
const LOCKED_ON_PURPOSE = [
  "ttsHealthLast", "ivrProblemLog", // filled in by the phone line and the voice check (live branch items 27, 28)
  "infoAlertPhone", "smsHelpReplyEnabled", "smsHelpText", "supportPhone", "recordingFlags", "recordingValues",
  "catalogTextMissingAt", "phonePayDeclinesPerDay", "googleLiveVoice", "deliveryAreasLoadedAt", "calendarEnabled",
  "operatorAcceptText", "callRecording", "sensitiveSwitchGuard", "phoneMutzeRegularWeeks", "glBaseCurrency", "holidayMutzeDeliveryAfterMin",
  "solaHealthDown", // Payments, Dec 3, 2026: filled in by the Sola health check
  "deliveryDistanceBandsOn", // Main WF-30, Dec 3, 2026: delivery price by distance needs a paid map service; locked Off until Abraham approves the cost
];

describe("long list C: every setting can be changed in Admin or is locked on purpose", () => {
  const defs = configDefs();

  it("no setting is missing from the settings list", () => {
    const missing = defs.filter((d) => (d.locked ?? "").startsWith("No entry in the settings list")).map((d) => d.key);
    expect(missing, "add these to src/lib/config-registry.ts").toEqual([]);
  });

  it("every locked setting is one of the known, reasoned locks", () => {
    const locked = defs.filter((d) => d.mode === "locked");
    expect(locked.map((d) => d.key).filter((k) => !LOCKED_ON_PURPOSE.includes(k)), "a new lock needs a reason and a place on this list").toEqual([]);
    for (const d of locked) expect((d.locked ?? "").length, d.key).toBeGreaterThan(20);
  });

  it("every editable or page setting names how it is changed", () => {
    for (const d of defs.filter((x) => x.mode === "edit")) expect(d.rule, d.key).toBeTruthy();
    for (const d of defs.filter((x) => x.mode === "page")) expect(d.page, d.key).toBeTruthy();
  });
});
