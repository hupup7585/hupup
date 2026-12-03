import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 23: a key set in Admin to "Forward the call to a phone number" dialed with no next step, so
   a busy number or no answer ended the call. Now the caller comes back to the screen the key was pressed on; a call
   that was answered and talked ends normally. Simulated call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAfwd23", fromNumber: "+18455550623", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { EMPTY_EDITOR, type Editor } from "@/lib/ivr/menu-editor";
import { SCREENS } from "@/lib/ivr/screens";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
// a built key on the main menu, set in Admin to forward the call
const builtKey = (SCREENS.menu?.keys ?? "").replace(/[^0-9]/g, "")[0] ?? "1";
const editor: Editor = { ...EMPTY_EDITOR, keys: { menu: [{ key: builtKey, on: true, action: { type: "forward", phone: "(845) 555-0199" } }] } };
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAfwd23", ...body }, callSid: "CAfwd23", from: "+18455550623" });
const plain = (x: string) => x.replace(/&amp;/g, "&");

beforeAll(async () => {
  // the Owner's published screens (Admin > Phone > Screens)
  await db.insert(schema.appSettings).values({ key: "screenEditor", value: editor as never });
});

describe("Hotline A item 23: Admin 'Forward the call' key", () => {
  it("the forward has a next step; busy / no answer comes back to the screen, never a bare end of the call", async () => {
    const xml = plain(await call("menu-choice", { Digits: builtKey }));
    expect(xml).toMatch(/<Dial [^>]*action="[^"]*\/api\/voice\/forward-done\?fwdFrom=menu"/);
    expect(xml).toContain("+18455550199");
    for (const status of ["busy", "no-answer", "failed"]) {
      const back = plain(await call("forward-done", { DialCallStatus: status }, "fwdFrom=menu"));
      expect(back).toContain("/api/voice/menu");
      expect(back).not.toContain("<Hangup/>");
    }
  });
  it("audit C1: a forward to a staff phone on Do Not Disturb never rings it; the caller comes back to the screen", async () => {
    const { saveSetting, clearSettingsCache } = await import("@/lib/settings");
    await saveSetting("staffDndPhones", "(845) 555-0199");
    clearSettingsCache();
    const xml = plain(await call("menu-choice", { Digits: builtKey }));
    expect(xml).not.toContain("<Dial");
    expect(xml).toContain("/api/voice/forward-done?fwdFrom=menu");
    expect(plain(await call("forward-done", {}, "fwdFrom=menu"))).toContain("/api/voice/menu");
    await saveSetting("staffDndPhones", "");
    clearSettingsCache();
    expect(plain(await call("menu-choice", { Digits: builtKey }))).toContain("+18455550199"); // off again: rung as before
  });
  it("answered and talked: the call ends", async () => {
    expect(await call("forward-done", { DialCallStatus: "completed" }, "fwdFrom=menu")).toContain("<Hangup/>");
  });
});
