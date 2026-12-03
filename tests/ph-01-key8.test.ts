import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham's main menu, key by key, with the office open and closed. Runs through handleVoice on an in-memory
 * database; nothing is dialed for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmm", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAmm", ...body }, callSid: "CAmm", from: "+18455550199" });
const press = (d: string) => call("menu-choice", { Digits: d });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const MISSED = "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!";


/* PH-01 (Dec 2, 2026): main menu key 8, Admin "mainKey8Action". Default "catalog" (today). */
const approve = (...keys: string[]) => ((globalThis as { __ov?: object }).__ov = Object.fromEntries(keys.map((k) => [k, { text: k === "main_key8_schools" ? "For schools, corporate events and organizations, press 8." : "For our catalog, press 1. For schools, corporate events and organizations, press 2.", approvedAt: new Date() }])));

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.open = true;
  (globalThis as { __ov?: object }).__ov = {};
  await saveSetting("operatorTargets", "Operator | (845) 555-0175 | 20");
  await saveSetting("operatorMode", "sequential");
  await saveSetting("operatorAcceptPrompt", true);
  await saveSetting("ringTargets8", "Corporate desk | (845) 555-0102 | 25");
  await saveSetting("mainKey8Action" as never, "catalog" as never);
});

describe("PH-01: main menu key 8", () => {
  it("default: catalog; bookings key 9 rings line 8", async () => {
    expect(redirect(await press("8"))).toBe("catalog");
    expect(redirect(await call("book-choice", { Digits: "9" }))).toBe("ring?k=8");
  });
  for (const opt of ["schools", "submenu"]) {
    it(`${opt}: stays the catalog while its line waits for approval`, async () => {
      await saveSetting("mainKey8Action" as never, opt as never);
      expect(redirect(await press("8"))).toBe("catalog");
      expect(await call("menu")).not.toContain("For schools, corporate events");
    });
  }
  it("schools: once approved, key 8 rings line 8 and the menu says it", async () => {
    await saveSetting("mainKey8Action" as never, "schools" as never);
    approve("main_key8_schools");
    expect(redirect(await press("8"))).toBe("ring?k=8");
    expect(await call("menu")).toContain("For schools, corporate events and organizations, press 8.");
    expect(redirect(await call("book-choice", { Digits: "9" }))).toBe("ring?k=8");
    expect(redirect(await call("book-choice", { Digits: "8" }))).toBe("catalog?f=book");
  });
  it("submenu: once approved, 1 = catalog, 2 = line 8, star = main menu, other = not valid", async () => {
    await saveSetting("mainKey8Action" as never, "submenu" as never);
    approve("main_key8_submenu");
    expect(redirect(await press("8"))).toBe("key8-menu");
    const m = await call("key8-menu");
    expect(m).toContain("For our catalog, press 1.");
    expect(m).toContain("To go back to the main menu, press star."); // the approved shared star line after it
    expect(m).toContain('action="https://hupup.example/api/voice/key8-choice"');
    expect(redirect(await call("key8-choice", { Digits: "1" }))).toBe("catalog");
    expect(redirect(await call("key8-choice", { Digits: "2" }))).toBe("ring?k=8");
    expect(redirect(await call("key8-choice", { Digits: "*" }))).toBe("menu");
    const bad = await call("key8-choice", { Digits: "5" });
    expect(bad).toContain("not a valid");
    expect(redirect(bad)).toBe("key8-menu");
    expect(redirect(await call("book-choice", { Digits: "9" }))).toBe("ring?k=8");
  });
  it("operator: key 8 stays the catalog; key 0 rings the operator and then line 8's phones", async () => {
    await saveSetting("mainKey8Action" as never, "operator" as never);
    expect(redirect(await press("8"))).toBe("catalog");
    const { ringListFor } = await import("@/lib/ivr/routing");
    const { getSettings } = await import("@/lib/settings");
    const list = ringListFor((await getSettings()) as never, "0");
    expect(list.targets.map((t) => t.phone)).toEqual(["+18455550175", "+18455550102"]);
    await saveSetting("mainKey8Action" as never, "catalog" as never);
    expect(ringListFor((await getSettings()) as never, "0").targets.map((t) => t.phone)).toEqual(["+18455550175"]);
  });
});
