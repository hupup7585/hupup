import { describe, expect, it, vi } from "vitest";

/* New plan F7 (Rental spec checklist #49, Dec 3, 2026): one order text after a hang-up with items in the cart (off). Test data only; no real text is sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sent: { to: string; body: string; kind?: string }[] = [];
const rest = { now: false };
vi.mock("@/lib/sms", () => ({
  restNow: () => rest.now,
  sendMessage: async (i: { to: string; body: string; kind?: string; event?: string }) => {
    sent.push(i);
    const { db, schema } = await import("@/lib/db");
    await db.insert(schema.messages).values({ direction: "outbound", contactPhone: i.to, body: i.body, kind: i.kind, event: i.event } as never);
    return { sent: true };
  },
}));
let st: Record<string, unknown> = {};
vi.mock("@/lib/settings", async (orig) => {
  const o = await orig<typeof import("@/lib/settings")>();
  return { ...o, getSettings: async () => ({ ...o.SETTING_DEFAULTS, ...st }) };
});

import { sendCartLeftText } from "@/lib/cart-left-text";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const tpl = (text: string | null, draft: string | null = null, off: string[] = []) => JSON.stringify({ order: [], off, custom: [{ id: "c1", label: "Cart Left", use: "other", text, draft }] });
const call = { callSid: "CA_cart", from: "+18455550123", cartLeft: [10001], booked: false, now: new Date() };

describe("text after a hang-up with items in the cart", () => {
  it("off by default: nothing is sent", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneCartLeftTemplate).toBe("");
    expect(await sendCartLeftText(call)).toBe("skipped");
    expect(sent).toEqual([]);
  });
  it("a template still in draft, or turned off, sends nothing", async () => {
    st = { phoneCartLeftTemplate: "custom.c1", messageTemplates: tpl(null, "Draft words") };
    expect(await sendCartLeftText(call)).toBe("skipped");
    st = { phoneCartLeftTemplate: "custom.c1", messageTemplates: tpl("Approved words", null, ["custom.c1"]) };
    expect(await sendCartLeftText(call)).toBe("skipped");
    expect(sent).toEqual([]);
  });
  it("an approved template: one order text (consent checked by the texting code), never after a booking, once a day per number", async () => {
    st = { phoneCartLeftTemplate: "custom.c1", messageTemplates: tpl("Approved words") };
    expect(await sendCartLeftText({ ...call, booked: true })).toBe("skipped");
    expect(await sendCartLeftText({ ...call, cartLeft: [] })).toBe("skipped");
    expect(await sendCartLeftText(call)).toBe("sent");
    expect(sent).toEqual([expect.objectContaining({ to: "+18455550123", body: "Approved words", kind: "transactional" })]);
    expect(await sendCartLeftText(call)).toBe("skipped");
    expect(sent).toHaveLength(1);
  });
  it("audit: never on Shabbes or Yom Tov (a call that started before candle lighting)", async () => {
    st = { phoneCartLeftTemplate: "custom.c1", messageTemplates: tpl("Approved words") };
    rest.now = true;
    const before = sent.length;
    expect(await sendCartLeftText({ ...call, callSid: "CA_cart_shabbes", from: "+18455550177" })).toBe("skipped");
    expect(sent).toHaveLength(before);
    rest.now = false;
  });
  it("Admin accepts empty or a template code only", () => {
    expect(validateConfig(configDef("phoneCartLeftTemplate")!, "").ok).toBe(true);
    expect(validateConfig(configDef("phoneCartLeftTemplate")!, "custom.c12").ok).toBe(true);
    expect(validateConfig(configDef("phoneCartLeftTemplate")!, "Come back!").ok).toBe(false);
  });
});
