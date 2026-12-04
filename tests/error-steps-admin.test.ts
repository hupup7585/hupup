import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 31 (Abraham, Dec 2, 2026): Phone settings > Errors: the line and the action on a system error and on
   an unknown step. Defaults are today's; a second failure in the same call always ends it (no loop). Owner only, Undo. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings } from "@/lib/settings";
import { saveErrorStepsAction, undoErrorStepsAction } from "@/app/admin/(app)/phone/settings/error-actions";

// a broken session read (no CallSid) forces the error path, as in connecting-and-tech-error
const broken = (q = "") => handleVoice({ action: "book", query: new URLSearchParams(q), body: { CallSid: "CAerr" }, callSid: null as unknown as string, from: "+18455550931" });
const unknown = (q = "") => handleVoice({ action: "no-such-step", query: new URLSearchParams(q), body: { CallSid: "CA931" }, callSid: "CA931", from: "+18455550931" });
const redirectOf = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const form = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries({ phoneErrorLine: "tech_error", phoneErrorAction: "hangup", phoneUnknownStepLine: "went_wrong", phoneUnknownStepAction: "menu", ...v })) f.set(k, x);
  return f;
};

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("9C item 31: errors", () => {
  it("defaults are today's: tech_error, goodbye, hang up; unknown step: went_wrong, main menu", async () => {
    const s = await getSettings();
    expect([s.phoneErrorLine, s.phoneErrorAction, s.phoneUnknownStepLine, s.phoneUnknownStepAction]).toEqual(["tech_error", "hangup", "went_wrong", "menu"]);
    const xml = await broken();
    expect(xml).toContain("Our phone system is having a technical problem right now.");
    expect(xml).toContain("<Hangup/>");
    const u = await unknown();
    expect(redirectOf(u)).toBe("menu");
  });
  it("operator chosen: the line, then ring the operator; a second failure in the same call hangs up", async () => {
    await expect(saveErrorStepsAction(form({ phoneErrorAction: "operator" }))).rejects.toThrow(/Saved/);
    const xml = await broken();
    expect(xml).toContain("Our phone system is having a technical problem right now.");
    expect(xml).not.toContain("<Hangup/>");
    expect(redirectOf(xml)).toBe("ring?k=0&er=1");
    const again = await broken("k=0&er=1");
    expect(again).toContain("<Hangup/>");
    expect(redirectOf(again)).toBeUndefined();
  });
  it("unknown step to voicemail, with another line; Undo goes back", async () => {
    await expect(saveErrorStepsAction(form({ phoneErrorAction: "operator", phoneUnknownStepLine: "tech_error", phoneUnknownStepAction: "voicemail" }))).rejects.toThrow(/Saved/);
    const u = await unknown();
    expect(u).toContain("Our phone system is having a technical problem right now.");
    expect(redirectOf(u)).toBe("voicemail?er=1");
    await expect(undoErrorStepsAction()).rejects.toThrow(/Undone/);
    expect(redirectOf(await unknown())).toBe("menu");
  });
  it("a slot that does not exist or an unknown action saves nothing", async () => {
    const before = await getSettings();
    await expect(saveErrorStepsAction(form({ phoneErrorLine: "no_such_slot" }))).rejects.toThrow(/not a recording slot/);
    await expect(saveErrorStepsAction(form({ phoneErrorAction: "dial-911" }))).rejects.toThrow(/choose hang up/);
    const after = await getSettings();
    expect([after.phoneErrorLine, after.phoneErrorAction]).toEqual([before.phoneErrorLine, before.phoneErrorAction]);
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/error-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner(");
  });
});
