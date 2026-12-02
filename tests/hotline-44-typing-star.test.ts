import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline item 44 (Abraham, Dec 2, 2026): star on the fixed-length typing screens (zip, the phone numbers) goes back at
   once, as on the date screens. They now end on star (Twilio ends a key wait on one key only); pound is still the last
   counted key, so "10950#" and "8455550123#" still end at once. No key at all: the screen's own no-key step, as before.
   No wording changed. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA44b", fromNumber: "+18455550145", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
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

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA44b", ...body }, callSid: "CA44b", from: "+18455550145" });
const un = (s: string) => s.replace(/&amp;/g, "&");
const redirect = (xml: string) => un(xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1] ?? "").replace(/^.*\/api\/voice\//, "");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
const gather = (xml: string) => xml.match(/<Gather [^>]*>/)?.[0] ?? "";
/** What Twilio posts back to: the key wait's action (step and query). */
const action = (xml: string) => {
  const u = new URL(un(gather(xml).match(/action="([^"]+)"/)![1]));
  return { step: u.pathname.replace("/api/voice/", ""), q: u.search.slice(1) };
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

// screen, its star step back, a good entry, the step after a good entry
const SCREENS: [string, string, string, string, string][] = [
  ["addr-zip-enter", "", "addr-zip", "10950#", "addr-street"],
  ["addr-phone", "", "addr-lookup", "8455550123#", "addr-found"],
  ["phone-enter", "", "phone", "8455550123#", "phone-confirm"],
  ["tx-enter", "p=cat", "tx-which?p=cat", "8455550123#", ""],
];

describe("item 44: star at once on the zip and phone typing screens", () => {
  for (const [screen, q, starBack, good, next] of SCREENS) {
    it(screen, async () => {
      h.session.data = {};
      const xml = await call(screen, {}, q);
      const g = gather(xml);
      expect(g).toContain('finishOnKey="*"');
      expect(g).toContain('actionOnEmptyResult="true"');
      const a = action(xml);
      const fallthrough = redirect(xml); // what Twilio runs with no key, as before
      expect(new URLSearchParams(a.q).get("nk")).toBe(`https://hupup.example/api/voice/${fallthrough}`);
      // star first: Twilio ends at once, Digits "", FinishedOnKey "*": one step back
      expect(redirect(await call(a.step, { Digits: "", FinishedOnKey: "*" }, a.q))).toBe(starBack);
      // a few digits, then star: also back at once
      expect(redirect(await call(a.step, { Digits: "84", FinishedOnKey: "*" }, a.q))).toBe(starBack);
      // no key at all: the screen's own no-key step, exactly as before
      expect(redirect(await call(a.step, { Digits: "" }, a.q))).toBe(fallthrough);
      // a good entry with pound (the last counted key): as before
      h.session.data = {};
      const ok = await call(a.step, { Digits: good }, a.q);
      if (next) expect(ok).toContain(next);
      expect(ok).not.toContain("not a valid");
    });
  }
  it("the promo sign-up number (off today, no star step back) keeps pound", async () => {
    expect(gather(await call("promo-enter"))).toContain('finishOnKey="#"');
  });
  it("house number and unit: unchanged by default (pound ends at once); star at once only with the Admin switch on", async () => {
    for (const [screen, q] of [["addr-house", ""], ["addr-unit", "a=1"]] as const) {
      expect(gather(await call(screen, {}, q)), screen).toContain('finishOnKey="#"');
    }
    await saveSetting("phoneStarNowHouseUnit", true, null, "test");
    try {
      const house = await call("addr-house");
      expect(gather(house)).toContain('finishOnKey="*"');
      const a = action(house);
      expect(redirect(await call(a.step, { Digits: "", FinishedOnKey: "*" }, a.q))).toBe("ask?f=name");
      expect(redirect(await call(a.step, { Digits: "" }, a.q))).toBe(redirect(house)); // no key: as before
      h.session.data = {};
      expect(redirect(await call(a.step, { Digits: "12#" }, a.q))).toBe("addr-zip"); // pound typed as a key still works
      const unit = await call("addr-unit", {}, "a=1");
      const u = action(unit);
      expect(redirect(await call(u.step, { Digits: "", FinishedOnKey: "*" }, u.q))).toBe("addr-unit-ask");
      expect(said(await call(u.step, { Digits: "#" }, u.q))).toContain("not a valid"); // pound with nothing: the wrong-key line, as before
    } finally {
      await saveSetting("phoneStarNowHouseUnit", false, null, "test");
    }
  });
});
