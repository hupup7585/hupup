import { describe, expect, it, vi } from "vitest";

/* O41 (Phase 1): with a test address set, every email goes only there; sign-in codes still reach the person. Blank = today. */
const h = vi.hoisted(() => ({ sent: [] as { to: unknown; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
  if (String(url).includes("resend")) {
    const b = JSON.parse(String(init?.body ?? "{}")) as { to?: unknown; subject: string };
    h.sent.push({ to: b.to, subject: b.subject });
  }
  return new Response(JSON.stringify({ id: "e1" }), { status: 200 });
});

import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { emailTestRoute } from "@/lib/email-test-route";
import { sendEmail } from "@/lib/notify";

const set = async (v: string) => (await saveSetting("emailTestOnlyTo" as never, v as never), clearSettingsCache());
const flat = (to: unknown) => JSON.stringify(to);

describe("O41 email test address", () => {
  it("blank by default; All Settings refuses a bad address", () => {
    expect(SETTING_DEFAULTS.emailTestOnlyTo).toBe("");
    const d = configDef("emailTestOnlyTo")!;
    expect(d.rule!("not an address")).toBeTruthy();
    expect(d.rule!("")).toBeNull();
    expect(d.rule!("test@example.com")).toBeNull();
  });
  it("the routing rule", () => {
    expect(emailTestRoute("a@x.com", "Hi", "auto", "")).toEqual({ to: "a@x.com", subject: "Hi", test: false });
    expect(emailTestRoute("a@x.com", "Hi", "auto", "t@x.com")).toEqual({ to: "t@x.com", subject: "[Test, for a@x.com] Hi", test: true });
    expect(emailTestRoute("a@x.com", "Code", "code", "t@x.com").to).toBe("a@x.com");
  });
  it("sendEmail: blank = the real address; set = only the test address; codes still go to the person", async () => {
    process.env.RESEND_API_KEY = "re_test";
    await sendEmail("customer@example.com", "Your order", "Thanks", [], { record: false });
    expect(flat(h.sent.at(-1)?.to)).toContain("customer@example.com");
    await set("owner-test@example.com");
    await sendEmail("customer@example.com", "Your order", "Thanks", [], { record: false });
    expect(flat(h.sent.at(-1)?.to)).toContain("owner-test@example.com");
    expect(flat(h.sent.at(-1)?.to)).not.toContain("customer@example.com\"");
    expect(h.sent.at(-1)?.subject).toBe("[Test, for customer@example.com] Your order");
    await sendEmail("staff@example.com", "Sign-in code", "123456", [], { record: false, kind: "code" });
    expect(flat(h.sent.at(-1)?.to)).toContain("staff@example.com");
    await set("");
    delete process.env.RESEND_API_KEY;
  });
});
