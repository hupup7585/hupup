import { describe, expect, it, vi } from "vitest";

/*
 * Board item 34, Admin side (Nov 30, 2026): the main session's new Yom Tov line (yomtov_cutoff_saved, with {day} and
 * {time}) is marked waiting for Abraham's OK. Hotline prompts lists every waiting line at the top with its words, and
 * Approve works for a line with two changing parts (as is, or after an edit that keeps both).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/prompt-recordings", async (orig) => ({ ...(await orig<typeof import("@/lib/prompt-recordings")>()), makeGoogleRecording: async () => null }));

import { readFileSync } from "node:fs";
import { PROMPTS, loadPromptOverrides, promptText, promptWaiting, type PromptKey } from "@/lib/ivr/prompts";
import { lineStatus } from "@/lib/prompt-status";
import { approveDraft, saveDraft, validateWording, PromptError } from "@/lib/prompt-versions";
import { approvePrompt } from "@/lib/prompt-recordings";

// the main session's real waiting line (item 34 phone side), and a stand-in of the same shape for the edit test
const KEY = "yomtov_cutoff_saved" as PromptKey;
const KEY2 = "test_yomtov_two_vars_edit" as PromptKey;
const line = { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved (test)", text: "Yom Tov is starting soon. We will save your items until {day} at {time}.", vars: ["day", "time"], pending: true };
Object.assign(PROMPTS as Record<string, unknown>, { [KEY2]: { ...line } });

describe("a waiting line with {day} and {time}", () => {
  it("waits (never plays) until approved; Approve this wording makes it live with both parts filled in", async () => {
    expect(promptWaiting(await loadPromptOverrides(), KEY)).toBe(true);
    expect(lineStatus(KEY, await loadPromptOverrides()).status).toBe("Waiting for approval");
    await approvePrompt(KEY, null);
    const o = await loadPromptOverrides();
    expect(promptWaiting(o, KEY)).toBe(false);
    expect(lineStatus(KEY, o).status).toBe("Live");
    expect(PROMPTS[KEY]).toMatchObject({ pending: true, vars: ["day", "time"] });
    expect(promptText(o, KEY, { day: "Tuesday", time: "9:15 PM" })).toContain("one hour after Yom Tov, Tuesday night, at 9:15 PM.");
  });

  it("an edit must keep both parts; approving the edit makes the line live (approved)", async () => {
    expect(() => validateWording(KEY2, "Yom Tov is starting soon. We will save your items until {day}.")).toThrow(PromptError);
    const v = await saveDraft(KEY2, "Yom Tov is starting soon. Your items are saved until {day}, at {time}.", null);
    await approveDraft(v.id, null);
    const o = await loadPromptOverrides();
    expect(promptWaiting(o, KEY2)).toBe(false);
    expect(promptText(o, KEY2, { day: "Tuesday", time: "9:15 PM" })).toBe("Yom Tov is starting soon. Your items are saved until Tuesday, at 9:15 PM.");
  });

  it("Hotline Prompts lists every waiting line at the top, with its words and its changing parts", () => {
    const page = readFileSync("src/app/admin/(app)/phone/prompts/page.tsx", "utf8");
    expect(page).toContain("data-waiting-approval");
    expect(page).toContain("Waiting for Your Approval");
    expect(page).toContain("changing parts");
  });
});
