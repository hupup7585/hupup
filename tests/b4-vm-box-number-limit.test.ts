import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hark's phone check (Nov 30, 2026, 5:10 PM ET), B4 security: a real call on Sun Nov 29, 2:54 AM ET pressed star 7 4
   during the key 9 greeting and then tried 10 wrong box numbers; the box number had no try limit. Now, like the
   password: after 3 wrong box numbers from the same caller (this call, or the same number within 30 minutes) the call
   hears "Sorry, that is not a valid selection." (not_valid), then disconnect_goodbye, and ends. Existing recordings
   only. Whole simulated call on the in-memory database. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAb4", fromNumber: "+18457705049", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sid: "CAb4",
  from: "+18457705049",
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: h.sid, ...body }, callSid: h.sid, from: h.from });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const NOT_VALID_TRY = "Sorry, that is not a valid selection. Please try again.";
const asCaller = (sid: string, from: string) => {
  h.sid = sid;
  h.from = from;
  Object.assign(h.session, { callSid: sid, fromNumber: from, data: {} });
};
let secBox = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.adminUsers).values({ name: "Abraham", phone: "+18457777585", email: "owner@example.com", role: "owner", active: true });
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18455550111", email: "sara@example.com", role: "secretary", active: true });
  const { ensurePersonalBoxes } = await import("@/lib/vm-boxes");
  const boxes = await ensurePersonalBoxes();
  secBox = boxes.find((b) => b.boxNumber === "2")!.id;
});

describe("B4: the voicemail box number has a try limit", () => {
  it("two wrong box numbers: 'not a valid selection, please try again' and the box number again; a right one still works", async () => {
    asCaller("CAb4-a", "+18455550444");
    for (const d of ["77", "4"]) {
      const x = await call("vm-num-heard", { Digits: d });
      expect(said(x)).toEqual([NOT_VALID_TRY]);
      expect(redirect(x)).toBe("vm-num");
    }
    expect(redirect(await call("vm-num-heard", { Digits: "2" }))).toBe(`vm-pass?b=${secBox}`);
  });

  it("the Nov 29 call: three wrong box numbers end the call with the existing lines (not_valid, disconnect_goodbye)", async () => {
    asCaller("CAb4-real", "+18457705049");
    for (const d of ["11", "22"]) expect(redirect(await call("vm-num-heard", { Digits: d }))).toBe("vm-num");
    const third = await call("vm-num-heard", { Digits: "33" });
    expect(said(third).join(" ")).toBe(`${PROMPTS.not_valid.text} ${PROMPTS.disconnect_goodbye.text}`); // "Bye for now!" plays as its own shared piece
    expect(third).toContain("<Hangup/>");
    expect(third).not.toContain("vm-num");
    // the right box number now does not help on this call
    const after = await call("vm-num-heard", { Digits: "2" });
    expect(after).toContain("<Hangup/>");
    expect(after).not.toContain("vm-pass");
    const logged = await db.select().from(schema.voicemailActions).where(eq(schema.voicemailActions.action, "Wrong box number"));
    expect(logged.filter((l) => l.detail === "+18457705049")).toHaveLength(3);
  });

  it("calling again from the same number within 30 minutes: not asked for a box number; another number is", async () => {
    asCaller("CAb4-again", "+18457705049");
    const x = await call("vm-num");
    expect(said(x).join(" ")).toBe(`${PROMPTS.not_valid.text} ${PROMPTS.disconnect_goodbye.text}`);
    expect(x).toContain("<Hangup/>");
    asCaller("CAb4-other", "+18455550666");
    expect(said(await call("vm-num"))).toEqual(["Please enter your box number, then press pound."]);
  });

  it("after 30 minutes the same number may try again", async () => {
    await db.update(schema.voicemailActions).set({ createdAt: new Date(Date.now() - 31 * 60_000) }).where(eq(schema.voicemailActions.detail, "+18457705049"));
    asCaller("CAb4-later", "+18457705049");
    expect(said(await call("vm-num"))).toEqual(["Please enter your box number, then press pound."]);
  });
});
