import { describe, expect, it, vi } from "vitest";

/* O42 (Phase 1): the same message to the same person within the minutes set is not sent twice. 0 = today. */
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
  if (String(url).includes("resend")) h.resend.push(String(init?.body ?? ""));
  return new Response(JSON.stringify({ id: "e1" }), { status: 200 });
});

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { guardMinutes, DUPLICATE_NOTE } from "@/lib/duplicate-guard";
import { sendEmail, sendSms } from "@/lib/notify";

const set = async (v: string) => (await saveSetting("duplicateGuardMinutes" as never, v as never), clearSettingsCache());

describe("O42 duplicate guard", () => {
  it("0 by default; the number is kept to 0..1440", () => {
    expect(SETTING_DEFAULTS.duplicateGuardMinutes).toBe("0");
    expect(configDef("duplicateGuardMinutes")).toMatchObject({ type: "int", min: 0, max: 1440 });
    expect([guardMinutes("0"), guardMinutes(""), guardMinutes("x"), guardMinutes("10"), guardMinutes("99999")]).toEqual([0, 0, 0, 10, 1440]);
  });

  it("texts: off = sent twice as today; on = the repeat is stopped; other words still go; codes never stopped", async () => {
    process.env.TWILIO_ACCOUNT_SID ??= "AC_test";
    const to = "+18455550971";
    const a = await sendSms(to, "Owner alert one", { kind: "system", event: "owner_alert" });
    const b = await sendSms(to, "Owner alert one", { kind: "system", event: "owner_alert" });
    expect([a.error, b.error]).not.toContain(DUPLICATE_NOTE);
    await set("10");
    const c = await sendSms(to, "Owner alert one", { kind: "system", event: "owner_alert" });
    expect(c.sent).toBe(false);
    expect(c.error).toBe(DUPLICATE_NOTE);
    const d = await sendSms(to, "Owner alert two", { kind: "system", event: "owner_alert" });
    expect(d.error).not.toBe(DUPLICATE_NOTE);
    await sendSms(to, "Your code is 123456", { kind: "system", event: "login_code" });
    const e = await sendSms(to, "Your code is 123456", { kind: "system", event: "login_code" });
    expect(e.error).not.toBe(DUPLICATE_NOTE);
    await set("0");
  });

  it("emails: on = the same email is not sent twice; sign-in codes always go", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await set("10");
    const a = await sendEmail("dup@example.com", "Your order", "Thanks", [], { kind: "auto" });
    expect(a.sent).toBe(true);
    const b = await sendEmail("dup@example.com", "Your order", "Thanks", [], { kind: "auto" });
    expect(b).toEqual({ sent: false, error: DUPLICATE_NOTE });
    expect((await sendEmail("dup@example.com", "Your order", "Thanks again", [], { kind: "auto" })).sent).toBe(true);
    await sendEmail("dup@example.com", "Code", "111111", [], { kind: "code" });
    expect((await sendEmail("dup@example.com", "Code", "111111", [], { kind: "code" })).sent).toBe(true);
    await set("0");
    expect((await sendEmail("dup@example.com", "Your order", "Thanks", [], { kind: "auto" })).sent).toBe(true);
    delete process.env.RESEND_API_KEY;
  });
  it("audit Dec 3, 2026: still works while the email test address is set", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await set("10");
    await saveSetting("emailTestOnlyTo" as never, "tester@example.com" as never);
    clearSettingsCache();
    expect((await sendEmail("dup2@example.com", "Your receipt", "Paid", [], { kind: "auto" })).sent).toBe(true);
    expect(await sendEmail("dup2@example.com", "Your receipt", "Paid", [], { kind: "auto" })).toEqual({ sent: false, error: DUPLICATE_NOTE });
    expect((await sendEmail("other@example.com", "Your receipt", "Paid", [], { kind: "auto" })).sent).toBe(true);
    await saveSetting("emailTestOnlyTo" as never, "" as never);
    await set("0");
    delete process.env.RESEND_API_KEY;
  });
  it("audit Dec 3, 2026: two pictures with the same words are different texts; the same picture again is stopped", async () => {
    await set("10");
    const to = "+18455550983";
    const a = await sendSms(to, "Bounce house", { kind: "system", event: "owner_alert", mediaUrls: ["https://x.example/a.jpg"] } as never);
    const b = await sendSms(to, "Bounce house", { kind: "system", event: "owner_alert", mediaUrls: ["https://x.example/b.jpg"] } as never);
    const c = await sendSms(to, "Bounce house", { kind: "system", event: "owner_alert", mediaUrls: ["https://x.example/b.jpg"] } as never);
    expect(a.error).not.toBe(DUPLICATE_NOTE);
    expect(b.error).not.toBe(DUPLICATE_NOTE);
    expect(c.error).toBe(DUPLICATE_NOTE);
    await set("0");
  });
  it("audit Dec 3, 2026: an email with its own file (an updated invoice) is never stopped", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await set("10");
    const pdf = [{ filename: "invoice.pdf", content: "JVBERi0=" }];
    expect((await sendEmail("inv@example.com", "Invoice 1031", "Attached", pdf, { kind: "auto" })).sent).toBe(true);
    expect((await sendEmail("inv@example.com", "Invoice 1031", "Attached", pdf, { kind: "auto" })).sent).toBe(true);
    await set("0");
    delete process.env.RESEND_API_KEY;
  });
});
