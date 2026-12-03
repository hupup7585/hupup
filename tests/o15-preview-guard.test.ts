import { afterEach, describe, expect, it, vi } from "vitest";

/* O15 (Website-First p2 rule 4, p11 test 15; Complete Rental System p17 test 21): with the switch on, a preview build
 * never sends a real text or email even when it has Twilio and Resend keys. Off (the default) and on the live site:
 * exactly as today. */
const h = vi.hoisted(() => ({ twilio: [] as string[], resend: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.twilio.push(p.to), { sid: `SM${h.twilio.length}`, status: "queued" }), list: async () => [] } }),
}));
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).includes("resend")) h.resend.push(String((JSON.parse(String(init?.body ?? "{}")) as { to?: unknown }).to));
  return new Response(JSON.stringify({ id: "e1" }), { status: 200 });
});

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { onPreviewOrDev, previewStopsSends } from "@/lib/preview-guard";
import { configDef } from "@/lib/config-registry";

const env = { ...process.env };
afterEach(() => {
  for (const k of ["VERCEL_ENV", "TWILIO_PHONE_NUMBER", "RESEND_API_KEY"]) (env[k] === undefined ? delete process.env[k] : (process.env[k] = env[k]));
});
const set = async (v: boolean) => (await saveSetting("previewNoRealSends", v), clearSettingsCache());

describe("O15 preview site never sends real texts or emails", () => {
  it("off by default, shown in All Settings", () => {
    expect(SETTING_DEFAULTS.previewNoRealSends).toBe(false);
    expect(configDef("previewNoRealSends")).toMatchObject({ mode: "edit", type: "bool" });
  });
  it("only a preview or development build is affected, never the live site", async () => {
    expect(onPreviewOrDev({ VERCEL_ENV: "preview" } as never)).toBe(true);
    expect(onPreviewOrDev({ VERCEL_ENV: "development" } as never)).toBe(true);
    expect(onPreviewOrDev({ VERCEL_ENV: "production" } as never)).toBe(false);
    expect(onPreviewOrDev({} as never)).toBe(false);
    await set(true);
    expect(await previewStopsSends({ VERCEL_ENV: "production" } as never)).toBe(false);
    expect(await previewStopsSends({ VERCEL_ENV: "preview" } as never)).toBe(true);
    await set(false);
    expect(await previewStopsSends({ VERCEL_ENV: "preview" } as never)).toBe(false);
  });
  it("on a preview with keys and the switch on: the text and the email are logged, not sent", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview", TWILIO_PHONE_NUMBER: "+18454157585", RESEND_API_KEY: "re_test" });
    await set(true);
    const { sendSms, sendEmail } = await import("@/lib/notify");
    const t = await sendSms("+18455550915", "Test text", { kind: "system", event: "owner_alert" } as never);
    const e = await sendEmail("o15@example.com", "Test", "Test body");
    expect(h.twilio).toEqual([]);
    expect(h.resend).toEqual([]);
    expect(t).toMatchObject({ sent: true, dev: true });
    expect((e as { dev?: boolean }).dev).toBe(true);
    // the control: the same sends with the switch off really go out (so the switch is what stopped them)
    await set(false);
    const t2 = await sendSms("+18455550915", "Test text", { kind: "system", event: "owner_alert" } as never);
    await sendEmail("o15@example.com", "Test", "Test body");
    expect(t2.sent).toBe(true);
    expect(h.twilio).toEqual(["+18455550915"]);
    expect(h.resend).toEqual(["o15@example.com"]);
  });
});
