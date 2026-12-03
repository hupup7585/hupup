import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026 05:58 U17: switch codes: guesses sent at the same moment each use a try (5 at most), and
   "constructor" is not a switch (it was taken as one). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent: string[] = [];
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, text: string) => { sent.push(text); return { sent: false, dev: true }; },
  sendEmail: async () => ({ sent: false }),
}));
process.env.ADMIN_PHONE = process.env.ADMIN_PHONE || "+18455550100";

import { saveSetting, clearSettingsCache } from "@/lib/settings";
import { checkSwitchCode, requestSwitchCode, sensitiveRefusal, SENSITIVE_SWITCHES } from "@/lib/switch-guard";

const form = (code: string, typed: string) => new Map([["switchCode", code], ["switchTyped", typed]]);
async function guard(on: boolean) {
  await saveSetting("sensitiveSwitchGuard", on, null);
  clearSettingsCache();
}

describe("U17: switch code tries", () => {
  it("10 wrong guesses at once: 5 are checked, the rest are refused; the right code then fails too (used up)", async () => {
    await guard(true);
    const r = await requestSwitchCode(1, "callRecording");
    const right = r.devCode!;
    const wrong = right === "000000" ? "111111" : "000000";
    const out = await Promise.all(Array.from({ length: 10 }, () => checkSwitchCode(1, "callRecording", wrong, "TURN ON CALL RECORDING")));
    expect(out.filter((m) => m?.startsWith("That code is not right")).length).toBe(5);
    expect(await checkSwitchCode(1, "callRecording", right, "TURN ON CALL RECORDING")).toMatch(/Too many/);
  });
  it("the right code works once", async () => {
    const r = await requestSwitchCode(1, "callRecording");
    expect(await checkSwitchCode(1, "callRecording", r.devCode!, "TURN ON CALL RECORDING")).toBeNull();
    expect(await checkSwitchCode(1, "callRecording", r.devCode!, "TURN ON CALL RECORDING")).not.toBeNull();
  });
  it("'constructor' is not a switch", async () => {
    sent.length = 0;
    expect((await requestSwitchCode(1, "constructor" as never)).ok).toBe(false);
    expect(sent).toHaveLength(0);
    void readFileSync; void sensitiveRefusal; void SENSITIVE_SWITCHES; void form;
  });
});

describe("decided item A10: what the safety check asks for (both by default)", () => {
  it("both by default; code only or typed words only when chosen; money switches always both; the check stays on", async () => {
    const { confirmMode, SETTING_DEFAULTS } = { ...(await import("@/lib/switch-guard")), ...(await import("@/lib/settings")) };
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).guardConfirmMode).toBe("both");
    expect(confirmMode({}, "callRecording")).toBe("both");
    expect(confirmMode({ guardConfirmMode: "code" }, "callRecording")).toBe("code");
    expect(confirmMode({ guardConfirmMode: "typed" }, "googleLiveVoice")).toBe("typed");
    for (const sw of ["solaPhonePayOn", "stripeProvider", "liveRefundsOn"]) expect(confirmMode({ guardConfirmMode: "typed" }, sw)).toBe("both");
    await guard(true);
    // typed only: the words alone pass (logged); wrong words still refused
    await saveSetting("guardConfirmMode", "typed", null);
    clearSettingsCache();
    expect(await sensitiveRefusal(1, "callRecording", true, form("", "turn on call recording"))).toBeNull();
    expect(await sensitiveRefusal(1, "callRecording", true, form("", "yes"))).toMatch(/^Type /);
    // ... but never for a money switch
    expect(await sensitiveRefusal(1, "liveRefundsOn", true, form("", "TURN ON LIVE REFUNDS"))).toMatch(/Ask for a new code first/);
    // code only: no words needed, the code is
    await saveSetting("guardConfirmMode", "code", null);
    clearSettingsCache();
    expect(await sensitiveRefusal(1, "callRecording", true, form("", ""))).toMatch(/Ask for a new code first/);
    const r = await requestSwitchCode(1, "callRecording");
    expect(await sensitiveRefusal(1, "callRecording", true, form(r.devCode!, ""))).toBeNull();
    await saveSetting("guardConfirmMode", "both", null);
    clearSettingsCache();
    expect(await sensitiveRefusal(1, "callRecording", true, form("", "TURN ON CALL RECORDING"))).toMatch(/Ask for a new code first/);
  });
});
