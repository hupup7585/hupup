import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* New plan 9C item 27 (Abraham, Dec 2, 2026): the keypad email endings (add, remove, reorder) on Phone settings. The ending
   menu is one line that names each ending and its key, so the Owner's list is used only once that line's words name it;
   until then today's keys stay. Simulated calls on the key 8 email steps (setup from catalog-key8). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAend", fromNumber: "+18455550927", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
  updateSession: async (_sid: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings } from "@/lib/settings";
import { ENDINGS_DEFAULT, endingMenuWords, menuNames } from "@/lib/email-endings";
import { saveEmailEndingsAction, undoEmailEndingsAction } from "@/app/admin/(app)/phone/settings/endings-actions";

const call = (action: string, body: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAend", ...body }, callSid: "CAend", from: "+18455550927" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const press = async (d: string) => {
  h.session.data = { catLocal: "yossi" };
  const r = redirect(await call("catalog-ending-choice", { Digits: d }));
  return { r, domain: h.session.data.catDomain };
};
const form = (v: string) => {
  const f = new FormData();
  f.set("phoneEmailEndings", v);
  return f;
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(() => {
  h.overrides = {};
});

describe("9C item 27: email endings", () => {
  it("defaults are today's: 1 gmail, 2 outlook, 3 yahoo, 4 icloud, 5 another", async () => {
    expect((await getSettings()).phoneEmailEndings.split("\n")).toEqual(ENDINGS_DEFAULT);
    expect(menuNames(endingMenuWords(ENDINGS_DEFAULT), ENDINGS_DEFAULT)).toBe(true);
    expect(await press("1")).toEqual({ r: "catalog-final", domain: "gmail.com" });
    expect(await press("4")).toEqual({ r: "catalog-final", domain: "icloud.com" });
    expect((await press("5")).r).toBe("catalog-part?part=domain");
  });
  it("a changed list waits while the ending menu still says today's endings: today's keys stay", async () => {
    await expect(saveEmailEndingsAction(form("yahoo.com\ngmail.com\naol.com"))).rejects.toThrow(/Saved/);
    expect(await press("1")).toEqual({ r: "catalog-final", domain: "gmail.com" });
    expect((await press("5")).r).toBe("catalog-part?part=domain");
  });
  it("once the ending menu's words name the list, its keys are used (reordered, one removed, one added)", async () => {
    h.overrides = { catalog_ending: { text: endingMenuWords(["yahoo.com", "gmail.com", "aol.com"]), audioUrl: null, approvedAt: new Date() } };
    expect(await press("1")).toEqual({ r: "catalog-final", domain: "yahoo.com" });
    expect(await press("3")).toEqual({ r: "catalog-final", domain: "aol.com" });
    expect((await press("4")).r).toBe("catalog-part?part=domain");
    expect((await press("5")).r).toBe("catalog-ending"); // not a key any more: not valid, the menu again
  });
  it("a recording whose words are not known keeps today's keys", async () => {
    h.overrides = { catalog_ending: { text: endingMenuWords(["yahoo.com", "gmail.com", "aol.com"]), audioUrl: "https://x/y.mp3", recordingId: 5 } };
    expect(await press("1")).toEqual({ r: "catalog-final", domain: "gmail.com" });
  });
  it("Undo goes back; bad lists save nothing", async () => {
    await expect(undoEmailEndingsAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneEmailEndings.split("\n")).toEqual(ENDINGS_DEFAULT);
    await expect(saveEmailEndingsAction(form("gmail"))).rejects.toThrow(/not an email ending/);
    await expect(saveEmailEndingsAction(form(""))).rejects.toThrow(/at least one/);
    await expect(saveEmailEndingsAction(form("a.com b.com c.com d.com e.com f.com g.com h.com i.com".replace(/ /g, "\n")))).rejects.toThrow(/at most 8/);
    expect((await getSettings()).phoneEmailEndings.split("\n")).toEqual(ENDINGS_DEFAULT);
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/endings-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
