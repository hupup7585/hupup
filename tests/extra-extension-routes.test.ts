import { describe, expect, it, vi } from "vitest";

/*
 * Parked question for Abraham (Dec 2, 2026): how callers reach an added extension. Built around it: which line's phones
 * each added extension rings (Phone settings). Not set = not connected. Simulated calls on the hidden ext step.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings, saveSetting } from "@/lib/settings";
import { extraRoute } from "@/lib/ivr/routing";
import { saveExtraRoutesAction, undoExtraRoutesAction } from "@/app/admin/(app)/phone/settings/extension-actions";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAx6" }, callSid: "CAx6", from: "+18455550906" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("added extensions: which phones they ring", () => {
  it("not connected by default: the general voicemail", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    await saveSetting("ringExtraLines", "6 | Party Planning");
    expect((await getSettings()).ringExtraRoutes).toBe("");
    expect(redirect(await call("ext", "n=6"))).toBe("voicemail?x=9");
  });
  it("set to ring like customer service: the ext step rings that line; Undo goes back", async () => {
    await expect(saveExtraRoutesAction(form({ route_6: "4" }))).rejects.toThrow(/Saved/);
    expect(redirect(await call("ext", "n=6"))).toBe("ring?k=4");
    await expect(saveExtraRoutesAction(form({ route_6: "7" }))).rejects.toThrow(/choose a line/);
    await expect(undoExtraRoutesAction()).rejects.toThrow(/Undone/);
    expect(redirect(await call("ext", "n=6"))).toBe("voicemail?x=9");
  });
  it("an extension removed from the added list is never rung", () => {
    expect(extraRoute({ ringExtraLines: "7 | Other", ringExtraRoutes: '{"6":"4"}' }, "6")).toBeNull();
    expect(extraRoute({ ringExtraLines: "6 | Party", ringExtraRoutes: '{"6":"4"}' }, "6")).toBe("4");
  });
  it("the only way to the ext step is PH-15's pound menu (off until the Owner picks it and its words are approved); Owner only", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    // PH-15 (Dec 2, 2026): the way in is the "ext-pick-choice" step, reached only through extKeyLive (default "none")
    // P33 (Dec 3, 2026): plus the new extensions key and the typed number, both only with Abraham's approved words
    expect(flow.match(/back\(vr, "ext"|url\("ext"/g)).toHaveLength(3);
    expect(flow.split('async "ext33-choice"')[1].split("\n  },\n")[0]).toContain('back(vr, "ext"');
    expect(flow.split('async "ext-pick-choice"')[1].split("\n  },\n")[0]).toContain('back(vr, "ext"');
    const fns = readFileSync("src/app/admin/(app)/phone/settings/extension-actions.ts", "utf8").split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner(");
  });
});
