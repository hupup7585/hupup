import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 5 (Abraham, Dec 2, 2026): spoken answers. The number of hold clips while an answer is typed up
 * (4 today), and a switch per question for keypad only (name, email). The keypad questions are new lines waiting for
 * Abraham's words: on the live line nothing changes until they are approved; preview calls use them now.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ overrides: {} as Record<string, unknown> }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";
import { ensureSession, updateSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";

const sid = "CAspoken1";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550199" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const text = (xml: string) => xml.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550199");
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11", holdExpiresAt: new Date(Date.now() + 3600_000), callSid: sid } as never).returning();
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  await updateSession(sid, { orderId: o.id, data: { dayOrderIds: [o.id] } });
});
afterEach(() => {
  delete process.env.VERCEL_ENV;
  h.overrides = {};
});

describe("9A item 5: hold clips", () => {
  it("4 today; 2 from Admin", async () => {
    const [a] = await db.insert(schema.spokenAnswers).values({ callSid: sid, field: "name", recordingUrl: "https://x/r", durationSec: 2 } as never).returning();
    expect(redirect(await call("stt-check", {}, `f=name&a=${a.id}&w=3`))).toBe(`stt-check?f=name&a=${a.id}&w=4`);
    expect(redirect(await call("stt-check", {}, `f=name&a=${a.id}&w=4`))).toBe(`heard?f=name&a=${a.id}`);
    await set("timerSttHoldClips", "2");
    expect(redirect(await call("stt-check", {}, `f=name&a=${a.id}&w=2`))).toBe(`heard?f=name&a=${a.id}`);
    await set("timerSttHoldClips", "4");
  });
});

describe("9A item 5: keypad only", () => {
  it("off (today): the spoken question", async () => {
    expect(text(await call("ask", {}, "f=name"))).toContain(PROMPTS.ask_name.text);
  });
  it("on for the name: preview goes straight to typing with the keypad question; the live line asks as today until Abraham approves the words", async () => {
    await set("phoneKeypadOnly", "name");
    expect(redirect(await call("ask", {}, "f=name"))).toBe("type?f=name&ko=1");
    const typing = text(await call("type", {}, "f=name&ko=1"));
    expect(typing).toContain(PROMPTS.ask_name_keypad.text);
    expect(typing.indexOf(PROMPTS.ask_name_keypad.text)).toBeLessThan(typing.indexOf("Press 2 once for A"));
    // the email is still spoken
    expect(text(await call("ask", {}, "f=email"))).toContain("Please say your email address");
    process.env.VERCEL_ENV = "production";
    expect(text(await call("ask", {}, "f=name"))).toContain(PROMPTS.ask_name.text);
    h.overrides = { ask_name_keypad: { approvedAt: "2026-12-02" } };
    expect(redirect(await call("ask", {}, "f=name"))).toBe("type?f=name&ko=1");
    await set("phoneKeypadOnly", "");
  });
  it("Admin: listed names are checked; the lines wait for Abraham", () => {
    const d = configDef("phoneKeypadOnly")!;
    expect(d.mode).toBe("edit");
    expect(d.rule!("name, email")).toBeNull();
    expect(d.rule!("")).toBeNull();
    expect(d.rule!("street")).toMatch(/name and\/or email/);
    expect(PROMPTS.ask_name_keypad.pending).toBe(true);
    expect(PROMPTS.ask_email_keypad.pending).toBe(true);
    expect(configDef("timerSttHoldClips")!.mode).toBe("edit");
  });
});
