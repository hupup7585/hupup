import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 32 (Abraham, Dec 2, 2026): Phone settings > Blocked and Withheld Callers: the withheld caller IDs
   (add and remove) and what blocked callers get (busy, a line, voicemail). Defaults are today's. Owner only, Undo. */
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
import { getSettings, saveSetting } from "@/lib/settings";
import { WITHHELD_DEFAULT, withheldWords } from "@/lib/ivr/caller-filter";
import { saveBlockedCallersAction, undoBlockedCallersAction } from "@/app/admin/(app)/phone/settings/withheld-actions";

let n = 0;
const ring = (from: string) => handleVoice({ action: "incoming", query: new URLSearchParams(), body: { CallSid: `CA932${++n}` }, callSid: `CA932${n}`, from });
const redirectOf = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const form = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries({ phoneWithheldList: WITHHELD_DEFAULT.join("\n"), phoneBlockedAction: "busy", phoneBlockedLine: "", ...v })) f.set(k, x);
  return f;
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("blockedCallers", "withheld\n+18455550999 | test", null, "test");
});

describe("9C item 32: blocked and withheld callers", () => {
  it("defaults are today's: the fixed withheld list, a busy signal", async () => {
    expect(withheldWords(await getSettings())).toEqual(WITHHELD_DEFAULT);
    expect(await ring("Anonymous")).toContain('<Reject reason="busy"/>');
    expect(await ring("+18455550999")).toContain('<Reject reason="busy"/>');
    expect(await ring("")).toContain('<Reject reason="busy"/>');
    expect(await ring("+18455550123")).not.toContain("<Reject");
  });
  it("a word added counts as withheld; a word removed reaches the hotline", async () => {
    expect(await ring("spam-likely")).not.toContain("<Reject");
    await expect(saveBlockedCallersAction(form({ phoneWithheldList: "anonymous\nrestricted\nspam-likely" }))).rejects.toThrow(/Saved/);
    expect(await ring("spam-likely")).toContain('<Reject reason="busy"/>');
    expect(await ring("private")).not.toContain("<Reject");
    expect(await ring("")).toContain('<Reject reason="busy"/>'); // blank is locked
  });
  it("a line, then the end; the voicemail; Undo", async () => {
    await expect(saveBlockedCallersAction(form({ phoneBlockedAction: "line", phoneBlockedLine: "tech_error" }))).rejects.toThrow(/Saved/);
    const l = await ring("+18455550999");
    expect(l).toContain("Our phone system is having a technical problem right now.");
    expect(l).toContain("<Hangup/>");
    await expect(saveBlockedCallersAction(form({ phoneBlockedAction: "voicemail", phoneBlockedLine: "tech_error" }))).rejects.toThrow(/Saved/);
    expect(redirectOf(await ring("+18455550999"))).toBe("voicemail");
    await expect(undoBlockedCallersAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneBlockedAction).toBe("line");
  });
  it("bad values save nothing", async () => {
    const before = await getSettings();
    await expect(saveBlockedCallersAction(form({ phoneBlockedAction: "line", phoneBlockedLine: "" }))).rejects.toThrow(/needs a recording slot/);
    await expect(saveBlockedCallersAction(form({ phoneBlockedLine: "no_such_slot" }))).rejects.toThrow(/not a recording slot/);
    await expect(saveBlockedCallersAction(form({ phoneBlockedAction: "hang-up-forever" }))).rejects.toThrow(/choose a busy signal/);
    await expect(saveBlockedCallersAction(form({ phoneWithheldList: "<script>" }))).rejects.toThrow(/not a word or a number/);
    const after = await getSettings();
    expect([after.phoneWithheldList, after.phoneBlockedAction, after.phoneBlockedLine]).toEqual([before.phoneWithheldList, before.phoneBlockedAction, before.phoneBlockedLine]);
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/withheld-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner(");
  });
});
