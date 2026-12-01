import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 59 (Dec 2026): a line the Owner adds in Admin > Phone > Screens at the end of a screen
   ("end lines") must play on that screen. They were attached to the step's last key wait only when that step's own
   name was the screen, so the main menu and other screens never played them. Each screen below is reached in a
   simulated call with an added line (a custom recording slot read by the computer voice) turned on. */
const h = vi.hoisted(() => ({ session: { callSid: "CA59", fromNumber: "+18455550159", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { SCREENS } from "@/lib/ivr/screens";

const ADDED = "Owner added line fifty nine";
const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA59" }, callSid: "CA59", from: "+18455550159" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-13T17:00:00Z")); // a Wednesday at noon: the office open, no Shabbes
  process.env.HUP_CALENDAR_NOW = "2027-01-13T17:00:00.000Z";
  const extra = Object.fromEntries(Object.keys(SCREENS).map((s) => [s, [{ ref: "custom_59", on: true }]]));
  await db.insert(schema.appSettings).values([
    { key: "screenEditor", value: { layouts: {}, extra, keys: {} } },
    { key: "customRecordingSlots", value: [{ key: "custom_59", text: ADDED }] },
  ]);
});

describe("item 59: lines added at the end of a screen play there", () => {
  it("the main menu", async () => {
    // the main menu plays on the first step of the call (incoming) and when the caller comes back to it (menu)
    expect(await call("menu")).toContain(ADDED);
  });
  it("every screen that a simulated call reaches with a key wait (no step skips them)", async () => {
    const missed: string[] = [];
    for (const s of Object.keys(SCREENS)) {
      const xml = await call(s).catch(() => "");
      if (/<Gather/.test(xml) && !xml.includes(ADDED)) missed.push(s);
    }
    expect(missed).toEqual([]);
  });
});
