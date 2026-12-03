import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MENU_COMBOS, PROMPTS, lineSetFingerprint, type PromptOverrides } from "@/lib/ivr/prompts";
import { wholeFits } from "@/lib/ivr/menu-editor";
import { COMBINED_APPROVAL_OPTIONS, combinedApprovalOf, combinedBatch, combinedReadiness } from "@/lib/combined-ready";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { titleCase } from "@/lib/title-case";

/* MN-01 (owner options, Dec 3, 2026): how Abraham approves combined recordings for upload. "each" (today) = his y per
 * file; "batch" = one y for a listed batch (file name and screen). "Automatic when every line is ready" is shown locked
 * (Needs Abraham's Rule Change) and is never a choice. Nothing uploads a file; an out of date combined never plays. */
const rec = (id: number) => ({ text: null, audioUrl: null, recordingId: id });

describe("MN-01 combined recordings upload approval", () => {
  it("starts as today (each), and the settings list offers only each and batch", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).combinedUploadApproval).toBe("each");
    const d = configDefs().find((x) => x.key === "combinedUploadApproval")!;
    expect(d.mode).toBe("edit");
    expect(d.type).toBe("choice");
    expect(d.choices).toEqual(["each", "batch"]);
    expect(d.rule!("automatic")).not.toBeNull();
    expect(d.rule!("batch")).toBeNull();
  });

  it("the automatic answer is shown locked with Abraham's rule change label; labels are Title Case", () => {
    const auto = COMBINED_APPROVAL_OPTIONS.find((o) => o.value === "automatic")!;
    expect(auto.locked).toBe(true);
    expect(auto.lockedLabel).toBe("Needs Abraham's Rule Change");
    expect(COMBINED_APPROVAL_OPTIONS.filter((o) => !o.locked).map((o) => o.value)).toEqual(["each", "batch"]);
    for (const o of COMBINED_APPROVAL_OPTIONS) expect(titleCase(o.label)).toBe(o.label);
    expect(combinedApprovalOf("automatic")).toBe("each");
    expect(combinedApprovalOf(undefined)).toBe("each");
    expect(combinedApprovalOf("batch")).toBe("batch");
  });

  it("the batch lists only files that can be made now (ready or out of date with every line recorded), with file name and screen", () => {
    const base = { cart_key: rec(1), book_back: rec(2) } as PromptOverrides;
    const b = combinedBatch(combinedReadiness(base), (id) => `Screen ${id}`);
    expect(b.find((x) => x.id === "cart_key")).toEqual({ id: "cart_key", slot: "whole_cart_key", fileName: "whole_cart_key.mp3", screen: "Screen cart_key" });
    expect(combinedBatch(combinedReadiness({})).length).toBe(0);
    const inUse = { ...base, whole_cart_key: { ...rec(9), lineSet: lineSetFingerprint("cart_key", base) } } as PromptOverrides;
    expect(combinedBatch(combinedReadiness(inUse)).some((x) => x.id === "cart_key")).toBe(false);
  });

  it("an out of date combined recording never plays (the separate lines play)", () => {
    const ids = Object.keys(MENU_COMBOS).filter((id) => `whole_${id}` in PROMPTS);
    for (const id of ids) {
      const base = {} as PromptOverrides;
      const made = { ...base, [`whole_${id}`]: { ...rec(900), lineSet: lineSetFingerprint(id, base) } } as PromptOverrides;
      expect(wholeFits(id, MENU_COMBOS[id], undefined, made)).toBe(true);
      const line = MENU_COMBOS[id].find((p) => p in PROMPTS)!;
      const changed = { ...made, [line]: rec(4242) } as PromptOverrides;
      expect(combinedReadiness(changed).find((r) => r.id === id)!.status).toBe("out-of-date");
      expect(wholeFits(id, MENU_COMBOS[id], undefined, changed)).toBe(false);
    }
  });

  it("the page only lists (no upload, no form) and reads the setting", () => {
    const page = readFileSync("src/app/admin/(app)/phone/screens/combined/page.tsx", "utf8");
    expect(page).not.toMatch(/"use server"|action=\{|startRecordingUpload/);
    expect(page).toContain("combinedUploadApproval");
    expect(page).toContain("data-combined-batch");
  });
});
