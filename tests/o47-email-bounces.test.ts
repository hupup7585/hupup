import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

/* O47 (Website-First p8 §9; Complete Rental System p12, p15; checklist 509): Resend's signed delivery notices are kept;
 * with the switch on, an address that bounced or marked us as spam is skipped until cleared; sign-in codes always go. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent: string[] = [];
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).includes("resend")) sent.push(String((JSON.parse(String(init?.body ?? "{}")) as { to?: unknown }).to));
  return new Response(JSON.stringify({ id: "e1" }), { status: 200 });
});

import { addressProblem, clearAddress, keepNotice, noticeSigned } from "@/lib/email-events";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const SECRET = `whsec_${Buffer.from("o47-test-signing-key-0123456789").toString("base64")}`;
const sign = (id: string, ts: string, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(SECRET.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;
const env = { ...process.env };
afterEach(() => {
  for (const k of ["RESEND_WEBHOOK_SECRET", "RESEND_API_KEY"]) (env[k] === undefined ? delete process.env[k] : (process.env[k] = env[k]));
});

describe("O47 email bounces and spam complaints", () => {
  it("checks Resend's signature: right one accepted, wrong or old one refused", () => {
    const now = Date.now();
    const ts = String(Math.floor(now / 1000));
    expect(noticeSigned(SECRET, { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, "{}") }, "{}", now)).toBe(true);
    expect(noticeSigned(SECRET, { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, "{}") }, '{"x":1}', now)).toBe(false);
    const old = String(Math.floor(now / 1000) - 600);
    expect(noticeSigned(SECRET, { id: "msg_1", timestamp: old, signature: sign("msg_1", old, "{}") }, "{}", now)).toBe(false);
    expect(noticeSigned("", { id: "msg_1", timestamp: ts, signature: "v1,x" }, "{}", now)).toBe(false);
  });
  it("the notice address: refused without the secret or a right signature; a signed notice is kept once", async () => {
    const { POST } = await import("@/app/api/email/events/route");
    const body = JSON.stringify({ type: "email.bounced", data: { to: ["Gone@Example.com"], subject: "Your receipt", bounce: { type: "Permanent", message: "No such user" } } });
    const ts = String(Math.floor(Date.now() / 1000));
    const req = (sig: string, id = "msg_b1") => new Request("http://x/api/email/events", { method: "POST", body, headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": sig } });
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect((await POST(req(sign("msg_b1", ts, body)))).status).toBe(503);
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
    expect((await POST(req("v1,bad"))).status).toBe(401);
    expect(await (await POST(req(sign("msg_b1", ts, body)))).json()).toEqual({ ok: true, kept: 1 });
    expect(await (await POST(req(sign("msg_b1", ts, body)))).json()).toEqual({ ok: true, kept: 0 }); // sent twice: kept once
    expect(await addressProblem("gone@example.com")).toBe("bounced");
  });
  it("off by default: emails still go to a bounced address, as today", async () => {
    expect(SETTING_DEFAULTS.emailSkipBadAddresses).toBe(false);
    expect(configDef("emailSkipBadAddresses")).toMatchObject({ mode: "edit", type: "bool" });
    process.env.RESEND_API_KEY = "re_test";
    const { sendEmail } = await import("@/lib/notify");
    sent.length = 0;
    expect((await sendEmail("gone@example.com", "Hello", "Text", [], { record: false })).sent).toBe(true);
    expect(sent).toEqual(["gone@example.com"]);
  });
  it("on: skipped with the reason; a sign-in code still goes; after Clear it goes again", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await saveSetting("emailSkipBadAddresses", true);
    clearSettingsCache();
    const { sendEmail } = await import("@/lib/notify");
    sent.length = 0;
    const r = await sendEmail("gone@example.com", "Hello", "Text", [], { record: false });
    expect(r).toMatchObject({ sent: false });
    expect(r.error).toMatch(/bounced/);
    expect((await sendEmail("gone@example.com", "Code", "123456", [], { record: false, kind: "code" })).sent).toBe(true);
    await keepNotice("msg_c1", { type: "email.complained", data: { to: "spam@example.com" } });
    expect(await addressProblem("spam@example.com")).toBe("marked our email as spam");
    // many "delivered" notices after a bounce do not hide it
    for (let i = 0; i < 30; i++) await keepNotice(`msg_d${i}`, { type: "email.delivered", data: { to: "spam@example.com" } });
    expect(await addressProblem("spam@example.com")).toBe("marked our email as spam");
    await clearAddress("gone@example.com", null);
    expect(await addressProblem("gone@example.com")).toBe(null);
    expect((await sendEmail("gone@example.com", "Hello", "Text", [], { record: false })).sent).toBe(true);
    expect(sent).toEqual(["gone@example.com", "gone@example.com"]);
  });

  it("audit Dec 4 (Other): a temporary bounce does not block the address; a permanent one does, also after a later temporary one", async () => {
    await keepNotice("msg_t1", { type: "email.bounced", data: { to: "full@example.com", bounce: { type: "Transient", subType: "MailboxFull", message: "Mailbox full" } } });
    expect(await addressProblem("full@example.com")).toBe(null);
    await keepNotice("msg_p1", { type: "email.bounced", data: { to: "full@example.com", bounce: { type: "Permanent", subType: "General", message: "No such user" } } });
    await keepNotice("msg_t2", { type: "email.bounced", data: { to: "full@example.com", bounce: { type: "Transient", subType: "General", message: "Try later" } } });
    expect(await addressProblem("full@example.com")).toBe("bounced");
    await keepNotice("msg_u1", { type: "email.bounced", data: { to: "odd@example.com", bounce: { type: "Undetermined" } } });
    expect(await addressProblem("odd@example.com")).toBe("bounced"); // unknown: treated as a bounce, as before
  });
});
