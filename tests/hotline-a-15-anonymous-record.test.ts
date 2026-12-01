import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 15: every hidden caller ID reaches us as the same number (+266696687), so anything saved
   under it was shared by every anonymous caller (box 108a's email, then offered to the next stranger). Nothing is saved
   or looked up under a caller ID that is not a real US number. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAanon", fromNumber: "+266696687", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = (from: string, action: string, body: Record<string, string> = {}, query = "") => {
  h.session.fromNumber = from;
  return handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAanon", ...body }, callSid: "CAanon", from });
};
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("Hotline A item 15: nothing saved under a hidden caller ID", () => {
  it("box 108a (save my email) from a hidden caller ID saves no customer record; the catalog still goes out", async () => {
    h.session.data = { catLocal: "stranger", catDomain: "example.com" };
    const xml = await call("+266696687", "catalog-save-choice", { Digits: "1" });
    expect(redirect(xml)).toBe("catalog-send");
    const rows = await db.select().from(schema.customers);
    expect(rows.filter((c) => c.phone === "+266696687")).toHaveLength(0);
    expect(rows.filter((c) => c.email === "stranger@example.com")).toHaveLength(0);
  });
  it("the same step from a US caller ID still saves the email with the number", async () => {
    h.session.data = { catLocal: "friend", catDomain: "example.com" };
    await call("+18455550166", "catalog-save-choice", { Digits: "1" });
    const rows = await db.select().from(schema.customers);
    expect(rows.find((c) => c.phone === "+18455550166")?.email).toBe("friend@example.com");
  });
  it("the directory lookup by 'the number calling' never looks up the hidden caller ID", async () => {
    h.session.data = {};
    await call("+266696687", "addr-lookup-choice", { Digits: "1" });
    expect(h.session.data.dirPhone).toBeUndefined();
  });
});
