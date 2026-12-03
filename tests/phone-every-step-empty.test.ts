import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone audit (long list A/B, Dec 3, 2026): every step of the phone line, reached with no keys and no values (a
 * replayed or cut-off request, a link typed by hand), answers with a normal step, never the technical-error goodbye.
 * In-memory database with one category and one item; simulated calls.
 */
const h = vi.hoisted(() => ({ errors: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign(() => ({ update: async () => ({}), fetch: async () => ({ status: "in-progress" }) }), { create: async () => ({ sid: "CAleg1" }) }),
    messages: { create: async () => ({ sid: "SM1" }) },
    recordings: Object.assign(() => ({ remove: async () => true }), { list: async () => [] }),
  }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice, handlerNames } from "@/lib/ivr/flow";

const TECH = "something went wrong on our end";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  await db.insert(schema.products).values({ categoryId: c.id, name: "Wheel Thrill", priceCents: 16500, quantity: 2, active: true });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void h.errors.push(a.map(String).join(" ").slice(0, 300)));
});

describe("every phone step with nothing sent", () => {
  it("answers each step normally (no technical-error goodbye)", async () => {
    const bad: string[] = [];
    let n = 0;
    for (const action of handlerNames()) {
      const sid = `CAempty${n++}`;
      h.errors.length = 0;
      let xml = "";
      try {
        xml = await handleVoice({ action, query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: "+18455550777" });
      } catch (e) {
        bad.push(`${action}: threw ${String(e).slice(0, 120)}`);
        continue;
      }
      if (xml.includes(TECH)) bad.push(`${action}: ${h.errors[0] ?? "technical error"}`);
      if (!xml.includes("<Response")) bad.push(`${action}: no answer`);
    }
    expect(n).toBeGreaterThan(200);
    expect(bad).toEqual([]);
  }, 300_000);
  it("answers each step normally with nonsense values and keys", async () => {
    const bad: string[] = [];
    const q = "p=abc&d=2026-13-45&c=x&k=zz&m=-3&q=99&n=%27&o=bad&i=-1&x=q&z=1:2:3&t=c9999&s=oops&to=nowhere&f=street&r=9";
    let n = 0;
    for (const action of handlerNames()) {
      const sid = `CAjunk${n++}`;
      h.errors.length = 0;
      let xml = "";
      try {
        xml = await handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, Digits: "7#*", SpeechResult: "<b>x</b>", RecordingUrl: "not a url", QueueTime: "x", CallStatus: "weird" }, callSid: sid, from: "+18455550778" });
      } catch (e) {
        bad.push(`${action}: threw ${String(e).slice(0, 120)}`);
        continue;
      }
      if (xml.includes(TECH)) bad.push(`${action}: ${h.errors[0] ?? "technical error"}`);
    }
    expect(bad).toEqual([]);
  }, 300_000);
});
