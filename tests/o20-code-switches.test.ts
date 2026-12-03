import { beforeEach, describe, expect, it, vi } from "vitest";

/* O-20 (deep check, Dec 2, 2026): switches that were in the code are Admin switches; defaults are today's values; a change
   takes effect without a deploy; turning on a sensitive one needs the code and typed words (turning off never does). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true, dev: true }) }));

import { SETTING_DEFAULTS, clearSettingsCache, getSettings } from "@/lib/settings";
import { CODE_SWITCHES, codeSwitch, rememberCodeSwitches } from "@/lib/code-switches";
import { saveCodeSwitches } from "@/lib/code-switch-save";
import { smsTermsV2Active, SMS_TERMS_V2_LIVE } from "@/lib/sms-terms-v2";
import { phonePromoMode, PHONE_PROMO_MODE } from "@/lib/phone-promo";
import { callOutActive, vmAccessActive } from "@/lib/vm-access";
import { linkOptionsActive, linkRulesActive } from "@/lib/late-payment";
import { featureSwitches } from "@/lib/feature-switches";
import { requestSwitchCode } from "@/lib/switch-guard";

const PROD = { VERCEL_ENV: "production" };
process.env.ADMIN_PHONE = "+18457777585";
const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
beforeEach(() => rememberCodeSwitches({}));

describe("switches that were in the code", () => {
  it("blank = exactly today's values", async () => {
    expect(SETTING_DEFAULTS.codeSwitchOverrides).toBe("");
    rememberCodeSwitches(await getSettings() as never);
    expect(smsTermsV2Active(PROD)).toBe(SMS_TERMS_V2_LIVE);
    expect(phonePromoMode()).toBe(PHONE_PROMO_MODE);
    expect([callOutActive(PROD), vmAccessActive(PROD), linkOptionsActive(PROD), linkRulesActive(PROD)]).toEqual([false, true, true, true]);
    for (const d of CODE_SWITCHES) expect(codeSwitch(d.id, d.today as never)).toBe(d.today);
  });
  it("turning one off works at once (no deploy, no code needed)", async () => {
    expect(await saveCodeSwitches(null, form({ cs_options_wording: "off" }))).toMatchObject({ ok: true, changed: ["options_wording"] });
    clearSettingsCache();
    await getSettings();
    expect(linkOptionsActive(PROD)).toBe(false);
    expect(featureSwitches(await getSettings() as never).find((f) => f.id === "options_wording")?.state).toBe("Off");
    expect(await saveCodeSwitches(null, form({ cs_options_wording: "today" }))).toMatchObject({ ok: true });
    clearSettingsCache();
    await getSettings();
    expect(linkOptionsActive(PROD)).toBe(true);
  });
  it("turning on a sensitive one (voicemail call-back) needs the code and the typed words", async () => {
    const refused = await saveCodeSwitches(null, form({ cs_vm_call_out: "on" }));
    expect(refused.ok).toBe(false);
    clearSettingsCache();
    await getSettings();
    expect(callOutActive(PROD)).toBe(false);
    const sent = await requestSwitchCode(null, "codeSwitchOn");
    expect(sent.devCode).toMatch(/^\d{6}$/);
    expect(await saveCodeSwitches(null, form({ cs_vm_call_out: "on", switchCode: sent.devCode!, switchTyped: "TURN ON THIS SWITCH" }))).toMatchObject({ ok: true });
    clearSettingsCache();
    await getSettings();
    expect(callOutActive(PROD)).toBe(true);
    // off again: no code
    expect(await saveCodeSwitches(null, form({ cs_vm_call_out: "off" }))).toMatchObject({ ok: true });
  });
  it("phone promo: a mode outside the list is refused; owner_test needs the code", async () => {
    expect((await saveCodeSwitches(null, form({ cs_phone_promo: "everyone" }))).ok).toBe(false);
    expect((await saveCodeSwitches(null, form({ cs_phone_promo: "owner_test" }))).ok).toBe(false);
  });
});
