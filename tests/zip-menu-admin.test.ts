import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan 9C item 26 (Abraham, Dec 2, 2026): the zip menu's towns (remove, reorder) on Phone settings. The menu is one
   line that names each town, its zip and its key, so the Owner's list is used only once that line's words name it;
   until then today's keys stay. Simulated calls on the address steps (setup from address-steps). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAzip", fromNumber: "+18455550926", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  overrides: {} as Record<string, unknown>,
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { getSettings } from "@/lib/settings";
import { ZIP_MENU_DEFAULT, zipMenuNames, zipMenuWords } from "@/lib/zip-menu";
import { saveZipMenuAction, undoZipMenuAction } from "@/app/admin/(app)/phone/settings/street-actions";

const call = (action: string, body: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAzip", ...body }, callSid: "CAzip", from: "+18455550926" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const press = async (d: string) => {
  h.session.data = {};
  const r = redirect(await call("addr-zip-choice", { Digits: d }));
  return { r, zip: h.session.data.zip };
};
const form = (v: string) => {
  const f = new FormData();
  f.set("phoneZipMenu", v);
  return f;
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(() => {
  h.overrides = {};
});

describe("9C item 26: zip menu towns", () => {
  it("defaults are today's: 1 Monroe 10950 ... 6 Harriman 10926, 7 another zip; today's line names them", async () => {
    expect((await getSettings()).phoneZipMenu.split("\n")).toEqual(ZIP_MENU_DEFAULT);
    expect(zipMenuWords(ZIP_MENU_DEFAULT)).toBe(PROMPTS.addr_zip.text);
    expect(zipMenuNames(PROMPTS.addr_zip.text, ZIP_MENU_DEFAULT)).toBe(true);
    expect(await press("1")).toEqual({ r: "addr-street", zip: "10950" });
    expect(await press("6")).toEqual({ r: "addr-street", zip: "10926" });
    expect((await press("7")).r).toBe("addr-zip-enter");
  });
  it("a changed list waits while the menu still says today's towns", async () => {
    await expect(saveZipMenuAction(form("10918\n10950\n10930"))).rejects.toThrow(/Saved/);
    expect(await press("1")).toEqual({ r: "addr-street", zip: "10950" });
    expect((await press("7")).r).toBe("addr-zip-enter");
  });
  it("once the menu's words name the list, its keys are used", async () => {
    h.overrides = { addr_zip: { text: zipMenuWords(["10918", "10950", "10930"]), audioUrl: null, approvedAt: new Date() } };
    expect(await press("1")).toEqual({ r: "addr-street", zip: "10918" });
    expect(await press("2")).toEqual({ r: "addr-street", zip: "10950" });
    expect((await press("4")).r).toBe("addr-zip-enter");
    expect((await press("7")).r).toBe("addr-zip"); // not a key any more
  });
  it("Undo; a zip with no street list saves nothing", async () => {
    await expect(undoZipMenuAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneZipMenu.split("\n")).toEqual(ZIP_MENU_DEFAULT);
    await expect(saveZipMenuAction(form("10950\n10940"))).rejects.toThrow(/no street list/);
    await expect(saveZipMenuAction(form(""))).rejects.toThrow(/at least one/);
    expect((await getSettings()).phoneZipMenu.split("\n")).toEqual(ZIP_MENU_DEFAULT);
  });
});
