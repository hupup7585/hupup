import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham's main menu, key by key, with the office open and closed. Runs through handleVoice on an in-memory
 * database; nothing is dialed for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAd04", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  open: true,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}), // merges data like the real session
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false })); // ringing rules: weekday (Phone Menu v3)
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open })); // each line's hours follow the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAd04", ...body }, callSid: "CAd04", from: "+18455550199" });
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { PROMPTS } from "@/lib/ivr/prompts";
const REGISTRY = readFileSync("src/lib/config-registry.ts", "utf8");

/*
 * Abraham, Dec 4, 2026 ("It should work even they have questions"): each open question is parked behind an Admin
 * setting that is off (today's behavior), and every new line is a draft until he approves its words.
 */
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const approve = (k: string) => ((globalThis as { __ov?: object }).__ov = { [k]: { text: PROMPTS[k as keyof typeof PROMPTS].text, approvedAt: new Date() } });
const P14_WORDS = "Ocean balls alone: the bounce house delivery charge.";
const FLOW = readFileSync("src/lib/ivr/flow.ts", "utf8");
void db; void schema;

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  (globalThis as { __ov?: object }).__ov = {};
  for (const k of ["key7OceanLineP14", "streetMoreLettersLine", "oceanPriceChangeLine", "key7NoBoatLine"]) await set(k, false);
  await set("termsLinkFailGo", "menu");
});

describe("Dec 4 parked questions: off by default, drafts until approved", () => {
  it("every new setting starts off (today), and is an Admin setting", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.streetMoreLettersLine, d.key7OceanLineP14, d.oceanPriceChangeLine, d.termsLinkFailGo]).toEqual([false, false, false, "menu"]);
    for (const k of ["streetMoreLettersLine", "key7OceanLineP14", "oceanPriceChangeLine", "termsLinkFailGo"]) expect(REGISTRY).toContain(`  ${k}: { mode: "edit"`);
  });

  it("every new line is a draft (pending) with no contractions", () => {
    for (const k of ["street_search_more_letters", "ocean_price_changed", "delivery_charges_live_p14", "delivery_charges_live_noboat"] as const) {
      expect(PROMPTS[k]).toMatchObject({ pending: true });
      expect(PROMPTS[k].text).not.toMatch(/\w'(s|t|re|ll|ve|d)\b/);
    }
  });

  it("key 7: the approved line while off, and while on with its words still waiting; the P14 draft only once approved", async () => {
    const run = async () => (await call("hours")).toString();
    const today = await run();
    expect(today).toContain("Ocean balls: free delivery.");
    expect(today).not.toContain(P14_WORDS);
    await set("key7OceanLineP14", true);
    expect(await run()).not.toContain(P14_WORDS); // words not approved yet
    approve("delivery_charges_live_p14");
    expect(await run()).toContain(P14_WORDS);
    await set("deliveryOceanAloneAsBalloon", false);
    expect(await run()).not.toContain(P14_WORDS); // P14 off: the approved line
    await set("deliveryOceanAloneAsBalloon", true);
  });

  it("P11 with no card payment on the call: as today by default; operator and text use existing steps", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payNowNoCardGo).toBe("today");
    expect(REGISTRY).toContain(`  payNowNoCardGo: { mode: "edit"`);
    expect(FLOW).toMatch(/if \(alt === "operator"\) return back\(vr, "ring", \{ k: "4" \}\);/);
    expect(FLOW).toMatch(/if \(alt === "text"\) return back\(vr, "tx-which", \{ p: "pay", o \}\);/);
  });

  it("key 7 with no extra-boat charge: never the draft until on and approved; then no boat amount", async () => {
    const run = async () => (await call("hours")).toString();
    await set("deliveryExtraBoatOn", false);
    expect(await run()).toContain("plus 0 dollars for each extra boat"); // today, the question for Abraham
    await set("key7NoBoatLine", true);
    expect(await run()).toContain("plus 0 dollars for each extra boat"); // words not approved yet
    approve("delivery_charges_live_noboat");
    const x = await run();
    expect(x).not.toContain("each extra boat");
    expect(x).toContain("Ocean balls: free delivery.");
    await set("deliveryExtraBoatOn", true);
    expect(await run()).not.toContain("0 dollars for each extra boat"); // a boat charge: the approved line
    await set("key7NoBoatLine", false);
  });

  it("the Terms link failure, the street search and the ocean price lines check their switch and their approved words", () => {
    expect(FLOW).toMatch(/termsLinkFailGo === "terms" && !promptWaiting\(ctx\.prompts, "went_wrong_try"\)/);
    expect(FLOW).toMatch(/streetMoreLettersLine === true && !promptWaiting\(ctx\.prompts, "street_search_more_letters"\)/);
    expect(FLOW).toMatch(/oceanPriceChangeLine !== true \|\| promptWaiting\(ctx\.prompts, "ocean_price_changed"\)/);
    expect(FLOW.match(/termsLinkFailed\(ctx, vr, n\)/g)?.length).toBe(3);
    // phone audit (Dec 4, 2026): the Terms step only once per call; ocean balls by their category kind, never the name
    expect(FLOW).toMatch(/!\(ctx\.session\?\.data as \{ termsFailRetried\?: boolean \} \| undefined\)\?\.termsFailRetried/);
    expect(FLOW).toMatch(/categoryKind\(\{ id: r\.catId, name: r\.cat \}, types\) === "ocean_balls"/);
  });
});
