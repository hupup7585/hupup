import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline item 44 (Abraham, Dec 2, 2026): star on the fixed-length typing screens (zip, the phone numbers) goes back at
   once, as on the date screens. They now end on star (Twilio ends a key wait on one key only); pound is still the last
   counted key, so "10950#" and "8455550123#" still end at once. No key at all: the screen's own no-key step, as before.
   No wording changed. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAph10", fromNumber: "+18455551010", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAph10", ...body }, callSid: "CAph10", from: "+18455551010" });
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

/* PH-10 (Dec 2, 2026): star on the house number and unit screens, per screen. Default follows item 44's switch (off). */
import { starModeFor } from "@/lib/ivr/flow";
const mode = async (house: string, unit: string) => {
  await saveSetting("phoneStarHouseMode" as never, house as never);
  await saveSetting("phoneStarUnitMode" as never, unit as never);
};
const post = async (screen: string, digits: string, finished?: string, q = "") => {
  const xml = await call(screen, {}, q);
  const a = action(xml);
  return redirect(await call(a.step, { Digits: digits, ...(finished ? { FinishedOnKey: finished } : {}) }, a.q));
};

describe("PH-10: star on the house number and unit screens", () => {
  it("default: the item 44 switch decides (off = pound, today)", () => {
    expect(starModeFor({}, "house")).toBe("pound");
    expect(starModeFor({ phoneStarNowHouseUnit: true }, "unit")).toBe("star");
    expect(starModeFor({ phoneStarNowHouseUnit: true, phoneStarUnitMode: "pound" }, "unit")).toBe("pound");
  });
  it("pound: '12#' saves, '12*' (pound wait) goes back, '*' goes back; ends on pound", async () => {
    await mode("pound", "pound");
    expect(gather(await call("addr-house"))).toContain('finishOnKey="#"');
    h.session.data = {};
    expect(await post("addr-house", "12#")).toBe("addr-zip");
    expect(await post("addr-house", "12*")).toBe("ask?f=name");
    expect(await post("addr-house", "*")).toBe("ask?f=name");
  });
  it("star: ends on star at once; '12' then star goes back; '12#' still saves", async () => {
    await mode("star", "pound");
    expect(gather(await call("addr-house"))).toContain('finishOnKey="*"');
    expect(await post("addr-house", "12", "*")).toBe("ask?f=name");
    expect(await post("addr-house", "", "*")).toBe("ask?f=name");
    h.session.data = {};
    expect(await post("addr-house", "12#")).toBe("addr-zip");
  });
  it("star_clears: star alone goes back; after digits it clears them and asks again", async () => {
    await mode("star_clears", "star_clears");
    expect(gather(await call("addr-house"))).toContain('finishOnKey="*"');
    expect(await post("addr-house", "", "*")).toBe("ask?f=name");
    h.session.data = {};
    expect(await post("addr-house", "12", "*")).toBe("addr-house");
    expect(h.session.data.house).toBeUndefined();
    h.session.data = { house: "12", street: "Forest Road" };
    expect(await post("addr-unit", "", "*", "a=1")).toBe("addr-unit-ask");
    expect(await post("addr-unit", "3", "*", "a=1")).toBe("addr-unit?a=1");
  });
  it("per screen: house on star, unit on pound", async () => {
    await mode("star", "pound");
    expect(gather(await call("addr-house"))).toContain('finishOnKey="*"');
    h.session.data = { house: "12", street: "Forest Road" };
    expect(gather(await call("addr-unit", {}, "a=1"))).toContain('finishOnKey="#"');
    await mode("default", "default");
  });
});
