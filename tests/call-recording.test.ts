import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Call recording (Abraham O): Owner switch, default OFF; notice first; nothing recorded before it. Nothing real is called. */
const h = vi.hoisted(() => ({
  session: { callSid: "CArec", fromNumber: "+18455550155", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  started: [] as string[],
  role: "owner" as "owner" | "secretary",
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
// the safety check (locked on since Q62) is tested on its own (tests/review2-switch-guard.test.ts)
vi.mock("@/lib/switch-guard", async (orig) => ({ ...(await orig<typeof import("@/lib/switch-guard")>()), sensitiveRefusal: async () => null }));
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
const approved = vi.hoisted(() => ({ notice: true }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (approved.notice ? { recording_notice: { text: null, audioUrl: null, approvedAt: new Date() } } : {}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireOwner: async () => {
    if (h.role !== "owner") throw new Error("NEXT_REDIRECT");
    return { userId: 1, role: "owner" };
  },
}));

import { handleVoice } from "@/lib/ivr/flow";
import { setTwilioForTests } from "@/lib/twilio-client";
import { getSettings, saveSetting } from "@/lib/settings";
import { saveRecordingAction } from "@/app/admin/(app)/settings/recording-actions";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CArec", ...body }, callSid: "CArec", from: "+18455550155" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const NOTICE = "This call may be monitored or recorded for quality and training purposes.";

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.started.length = 0;
  h.role = "owner";
  setTwilioForTests({ calls: (sid: string) => ({ recordings: { create: async () => (h.started.push(sid), { sid: "RE1" }) } }) });
});

describe("call recording", () => {
  it("OFF by default: no notice, nothing recorded, straight to the main menu", async () => {
    expect((await getSettings()).callRecording).toBe(false);
    const xml = await call("incoming");
    expect(xml).not.toContain("recorded");
    expect(redirect(xml)).toBe("menu?first=1");
    expect(h.started).toEqual([]);
  });

  it("ON: the greeting, then the notice; recording starts only after it; then the rest of the start and the main menu", async () => {
    await saveSetting("callRecording", true);
    const first = await call("incoming");
    expect(first.replace(/'/g, "&apos;")).toContain(NOTICE);
    expect(first.indexOf("Hi, thank you for calling Hup Up Attractions!")).toBeLessThan(first.indexOf(NOTICE)); // greeting first
    expect(redirect(first)).toBe("record-start");
    expect(h.started).toEqual([]); // nothing recorded while the notice plays
    expect(redirect(await call("record-start"))).toBe("menu?first=1&gr=1");
    const menu = await call("menu", {}, "first=1&gr=1");
    expect(menu).not.toContain("Hi, thank you"); // the greeting is not said twice
    expect(menu).toContain("To receive our catalog by text or email, press 8.");
    expect(h.started).toEqual(["CArec"]);
    await saveSetting("callRecording", false);
  });

  it("Phone Line audit (Dec 3, 2026): the switch stored as the text false or 0 is Off on the phone (no notice, nothing recorded)", async () => {
    for (const v of ["false", "0", "off", ""]) {
      await saveSetting("callRecording", v as never);
      const xml = await call("incoming");
      expect(xml).not.toContain("recorded");
      expect(redirect(xml)).toBe("menu?first=1");
    }
    await saveSetting("callRecording", false);
    expect(h.started).toEqual([]);
  });

  it("Owner switch: cannot be turned on without approving the notice; Secretary cannot change it; logged", async () => {
    const on = new FormData();
    on.set("callRecording", "on");
    expect((await saveRecordingAction(null, on)).ok).toBe(false);
    on.set("approveNotice", "on");
    expect((await saveRecordingAction(null, on)).ok).toBe(true);
    expect((await getSettings()).callRecording).toBe(true);
    expect((await saveRecordingAction(null, new FormData())).message).toBe("Call recording is OFF.");
    h.role = "secretary";
    await expect(saveRecordingAction(null, on)).rejects.toThrow();
    expect((await getSettings()).callRecording).toBe(false);
  });

  it("card numbers are never taken on a call (payment is a texted Sola link); a pause helper is ready if that ever changes", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).not.toMatch(/\.pay\(|<Pay/);
    expect(readFileSync("src/lib/call-recording.ts", "utf8")).toContain('status: "paused"');
  });
});
