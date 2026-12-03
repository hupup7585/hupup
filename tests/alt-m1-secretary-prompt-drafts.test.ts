import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/* M1 alternative (Owner options, Dec 3, 2026). Decision kept: only the Owner drafts and approves Hotline prompt
   wording. Switch "Secretary may draft prompt wording (not publish)", off by default: with it on, a Secretary saves
   drafts only; approving stays the Owner's. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const who = { current: { userId: 7, role: "secretary" as "owner" | "secretary" } };
vi.mock("@/lib/auth", () => ({
  currentStaff: async () => ({ ...who.current, name: "Test", phone: "", sessionId: 1 }),
  requireOwner: async () => {
    if (who.current.role !== "owner") throw new Error("NEXT_REDIRECT owner only");
    return who.current;
  },
}));

import { SETTING_DEFAULTS, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { isPromptDraftPath, secretaryMayDraft } from "@/lib/prompt-drafters";
import { pathAllowed } from "@/lib/staff-perms";
import { navFor } from "@/components/Sidebar";
import { approveDraftAction, savePromptAction } from "@/app/admin/(app)/phone/prompts/actions";
import { allVersions } from "@/lib/prompt-versions";

async function sw(on: boolean) {
  await saveSetting("officeDraftPrompts", on, null);
  clearSettingsCache();
}

describe("M1: Secretary may draft prompt wording (not publish)", () => {
  beforeEach(() => { who.current = { userId: 7, role: "secretary" }; });

  it("is off by default (today: Owner only) and shown in Admin as an editable switch", () => {
    expect(SETTING_DEFAULTS.officeDraftPrompts).toBe(false);
    const d = configDef("officeDraftPrompts")!;
    expect(d.mode).toBe("edit");
    expect(d.type).toBe("bool");
    expect(d.label).toContain("Secretary may draft prompt wording");
  });

  it("off: a Secretary cannot save a draft (sent away like today)", async () => {
    await sw(false);
    await expect(savePromptAction("main_menu", "A Secretary draft.")).rejects.toThrow(/NEXT_REDIRECT/);
    expect(secretaryMayDraft("secretary", false)).toBe(false);
    expect(await pathAllowed({ userId: 7, role: "secretary" }, "/admin/phone/prompts", false)).not.toBe(true);
  });

  it("on: a Secretary saves a draft, but approving it stays Owner only", async () => {
    await sw(true);
    const r = await savePromptAction("main_menu", "A Secretary draft for the main menu.");
    expect(r.ok).toBe(true);
    const draft = (await allVersions()).find((v) => v.promptKey === "main_menu" && v.status === "draft")!;
    expect(draft.createdBy).toBe(7);
    await expect(approveDraftAction(draft.id)).rejects.toThrow(/NEXT_REDIRECT/);
    expect((await allVersions()).find((v) => v.id === draft.id)!.status).toBe("draft");
    // the Owner approves it
    who.current = { userId: 1, role: "owner" };
    expect((await approveDraftAction(draft.id)).ok).toBe(true);
  });

  it("on: the page and menu open for a Secretary, only the Hotline prompts page itself (not the slots list)", async () => {
    await sw(true);
    expect(await pathAllowed({ userId: 7, role: "secretary" }, "/admin/phone/prompts", false)).toBe(true);
    expect(isPromptDraftPath("/admin/phone/prompts/slots")).toBe(false);
    expect(secretaryMayDraft("delivery", true)).toBe(false);
    const hrefs = (extra: string[]) => navFor("secretary", null, extra).flatMap((g) => g.items.map(([h]) => h));
    expect(hrefs([])).not.toContain("/admin/phone/prompts");
    expect(hrefs(["/admin/phone/prompts"])).toContain("/admin/phone/prompts");
    await sw(false);
  });

  it("the page hides every approve, restore and recording button in drafts-only mode", () => {
    const ed = readFileSync("src/app/admin/(app)/phone/prompts/PromptEditor.tsx", "utf8");
    expect(ed).toContain("{!props.draftOnly && <div");
    expect(ed).toContain('!props.draftOnly && props.codePending');
    expect(ed).toContain('v.status !== "live" && !props.draftOnly');
    expect(ed).toContain("!props.message && !props.draftOnly");
    const page = readFileSync("src/app/admin/(app)/phone/prompts/page.tsx", "utf8");
    expect(page).toContain("promptsAccess()");
    expect(page).toContain("data-draft-only");
    // approve, discard, restore, upload and recording actions keep requireOwner
    const acts = readFileSync("src/app/admin/(app)/phone/prompts/actions.ts", "utf8");
    for (const fn of ["approveDraftAction", "discardDraftAction", "restoreVersionAction", "approvePromptAction", "startRecordingAction", "selectRecordingAction"]) {
      const body = acts.slice(acts.indexOf(`export async function ${fn}`));
      expect(body.slice(0, 200), fn).toContain("requireOwner(\"/admin/phone/prompts\")");
    }
  });
});
