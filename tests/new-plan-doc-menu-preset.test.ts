import { describe, expect, it, vi } from "vitest";

/* New plan F4 (b) (Dec 3, 2026; Abraham's rule: conflicts stay as decided, the document's version is a one-click
   choice). The Rental Specification main menu loads into the Phone Screens DRAFT only; publishing is refused while the
   main menu words still name the live keys; once the words change and are published, key 3 goes to our attractions. */
const h = vi.hoisted(() => ({
  words: null as string | null,
  session: { callSid: "CAdocmenu", fromNumber: "+18455550633", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const o = await orig<typeof import("@/lib/ivr/prompts")>();
  return { ...o, loadPromptOverrides: async () => (h.words ? { main_menu: { text: h.words, audioUrl: null } } : {}) };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));

import { readFileSync } from "node:fs";
import { EMPTY_EDITOR, activeKey } from "@/lib/ivr/menu-editor";
import { DOC_MENU_KEYS, DOC_MENU_WORDS_PROBLEM, hasDocMenu, menuWordsStillLive, withDocMenu } from "@/lib/ivr/doc-menu-preset";
import { PROMPTS } from "@/lib/ivr/prompts";
import { draftEditor, editScreenDraft, liveEditor, publishScreens } from "@/lib/screen-drafts";
import { handleVoice } from "@/lib/ivr/flow";

describe("New plan F4 (b): the Rental Specification menu as a draft preset", () => {
  it("the preset sets keys 3, 4, 5, 6, 8 and 9 to live destinations; 1, 2, 7 and 0 stay as built", () => {
    const e = withDocMenu(EMPTY_EDITOR);
    expect(e.keys.menu.map((k) => k.key)).toEqual(["3", "4", "5", "6", "8", "9"]);
    expect(activeKey(e, "menu", "3")?.action).toEqual({ type: "screen", target: "learn" });
    expect(activeKey(e, "menu", "8")?.action).toEqual({ type: "ring", ext: "8" });
    expect(activeKey(e, "menu", "9")?.action).toEqual({ type: "voicemail", box: "9" });
    for (const k of ["1", "2", "7", "0"]) expect(activeKey(e, "menu", k)).toBeNull();
    expect(DOC_MENU_KEYS.every((k) => k.on)).toBe(true);
    expect(hasDocMenu(EMPTY_EDITOR)).toBe(false);
    expect(menuWordsStillLive(PROMPTS.main_menu.text)).toBe(true);
  });

  it("loading goes to the draft only; publishing is refused while the words name the live keys", async () => {
    await editScreenDraft("menu", 1, "phone.screen_doc_menu_loaded", (d) => withDocMenu(d));
    expect(hasDocMenu(await draftEditor())).toBe(true);
    expect(hasDocMenu(await liveEditor())).toBe(false); // callers keep the live menu
    await expect(publishScreens(1, "spec menu")).rejects.toThrow(DOC_MENU_WORDS_PROBLEM);
    expect(hasDocMenu(await liveEditor())).toBe(false);
  });

  it("with new words, it can be made live; a simulated call pressing 3 goes to our attractions", async () => {
    h.words = "For reservations, press 1. For instructions, press 2. To learn about our attractions, press 3. For customer service, press 4.";
    await publishScreens(1, "spec menu with new words");
    expect(hasDocMenu(await liveEditor())).toBe(true);
    const xml = await handleVoice({ action: "menu-choice", query: new URLSearchParams(), body: { CallSid: "CAdocmenu", Digits: "3" }, callSid: "CAdocmenu", from: "+18455550633" });
    expect(xml).toMatch(/\/api\/voice\/learn/);
    h.words = null;
  });

  it("Phone Screens has the one-click button, Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8");
    expect(page).toContain("loadDocMenuDraftAction");
    const act = readFileSync("src/app/admin/(app)/phone/screens/actions.ts", "utf8");
    expect(act).toMatch(/export async function loadDocMenuDraftAction\(\) \{\n  const o = await requireOwner/);
  });
});
