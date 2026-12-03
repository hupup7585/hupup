import { describe, expect, it } from "vitest";
import { connections } from "@/lib/connections";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* O21 (Phase 1): which services are connected, by key names only; values never returned. Off = today. */
describe("O21 connections panel", () => {
  it("off by default", () => {
    expect(SETTING_DEFAULTS.connectionsPanelOn).toBe(false);
    expect(configDef("connectionsPanelOn")).toMatchObject({ type: "bool" });
  });
  it("counts set keys and never returns a value", () => {
    const list = connections({ TWILIO_ACCOUNT_SID: "AC-secret-value", TWILIO_AUTH_TOKEN: "  ", RESEND_API_KEY: "re_secret" });
    expect(list.find((c) => c.service === "Twilio")?.set).toBe(1);
    expect(list.find((c) => c.service === "Resend")?.set).toBe(1);
    expect(JSON.stringify(list)).not.toMatch(/secret-value|re_secret/);
  });
});
