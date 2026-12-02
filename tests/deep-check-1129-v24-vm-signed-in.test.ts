import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V24: some full-voicemail steps by phone (erase, forward, the message actions)
   did not check the sign-in themselves; they were reachable only through Twilio-signed links. Every step past the
   sign-in now needs a signed-in box: without one the caller is sent to the sign-in, and nothing is erased. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAvmf", fromNumber: "+18457777585", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  from: "+18457777585",
  emails: [] as { to: string; subject: string; body: string; files: string[]; base64?: boolean }[],
  r2: new Map<string, number>(),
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
vi.mock("@/lib/notify", () => ({
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string, body: string, files: { filename: string; content: unknown }[] = []) => (h.emails.push({ to, subject, body, files: files.map((f) => f.filename), base64: files.every((f) => typeof f.content === "string") }), { sent: true }),
}));
vi.mock("@/lib/r2", () => ({
  r2Ready: () => true,
  r2Put: async (k: string, d: Uint8Array) => void h.r2.set(k, d.byteLength),
  r2Get: async () => new Response(new Uint8Array([1, 2, 3])),
  r2Delete: async (k: string) => void h.r2.delete(k),
  r2Used: async () => 0,
}));
vi.mock("@/lib/vm-audio", async (orig) => {
  const real = await orig<typeof import("@/lib/vm-audio")>();
  return {
    ...real,
    // three 5-second pieces per message (the real cutter is tested below)
    ensurePieces: async (v: { id: number; audioOf: number | null }) => {
      const id = v.audioOf ?? v.id;
      for (let i = 0; i < 3; i++) h.r2.set(real.pieceKey(id, i), 10);
      const { db, schema } = await import("@/lib/db");
      const { eq } = await import("drizzle-orm");
      await db.update(schema.voicemails).set({ pieces: 3 }).where(eq(schema.voicemails.id, id));
      return 3;
    },
    saveRecordingToR2: async (_u: string, key: string) => (h.r2.set(key, 10), true),
  };
});
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), fetchRecordingAudio: async () => new Response(new Uint8Array([9, 9])), notifyVoicemail: async () => ({ sent: 0 }) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAvmf", ...body }, callSid: "CAvmf", from: h.from });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const STAR = "To go back, press star.";
const NOT_VALID = "Sorry, that is not a valid selection. Please try again.";
let owner = 0;
let ownerBox = 0;
let secBox = 0;
let mainBoxId = 0;
let m1 = 0;
let m2 = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [o] = await db.insert(schema.adminUsers).values({ name: "Abraham", phone: "+18457777585", email: "owner@example.com", role: "owner", active: true }).returning();
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18455550111", email: "sara@example.com", role: "secretary", active: true });
  owner = o.id;
  const { ensurePersonalBoxes } = await import("@/lib/vm-boxes");
  const boxes = await ensurePersonalBoxes();
  ownerBox = boxes.find((b) => b.ownerUserId === owner)!.id;
  // item 13 (Dec 1, 2026): no default password any more; the Owner set "1234" in Admin
  for (const b of boxes) await (await import("@/lib/vm-boxes")).setBoxPin(b.id, "1234");
  secBox = boxes.find((b) => b.ownerUserId !== owner)!.id;
  expect(boxes.find((b) => b.id === ownerBox)!.boxNumber).toBe("1");
  expect(boxes.find((b) => b.id === secBox)!.boxNumber).toBe("2");
  const { mainBox } = await import("@/lib/voicemail");
  mainBoxId = (await mainBox()).id;
  const at = new Date("2026-11-23T19:42:00Z"); // Monday, Nov 23, 2:42 PM in New York
  const [a] = await db.insert(schema.voicemails).values({ boxId: ownerBox, fromNumber: "+18457777585", recordingSid: "RE1", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/AC/Recordings/RE1", durationSec: 14, state: "submitted", createdAt: at, transcriptionStatus: "off" }).returning();
  const [b] = await db.insert(schema.voicemails).values({ boxId: ownerBox, fromNumber: "+18455550222", recordingSid: "RE2", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/AC/Recordings/RE2", durationSec: 8, state: "submitted", createdAt: at, transcriptionStatus: "off" }).returning();
  m1 = a.id;
  m2 = b.id;
});
beforeEach(() => {
  h.emails.length = 0;
});

describe("V24 voicemail steps without a sign-in", () => {
  it("erase and message actions with no signed-in box: back to the sign-in, the message stays", async () => {
    h.session.data = {};
    expect(redirect(await call("vm-erase-key", { Digits: "1" }, `b=${ownerBox}&v=${m1}`))).toBe("vm-start");
    expect(redirect(await call("vm-act", { Digits: "7" }, `b=${ownerBox}&m=new&v=${m2}`))).toBe("vm-start");
    const rows = await db.select().from(schema.voicemails).where(eq(schema.voicemails.boxId, ownerBox));
    expect(rows.every((r) => !r.deletedAt)).toBe(true);
  });
  it("signed in: the same step works as before", async () => {
    expect(redirect(await call("vm-start"))).toBe(`vm-pass?b=${ownerBox}`);
    expect(redirect(await call("vm-pass-heard", { Digits: "1234" }, `b=${ownerBox}`))).toBe("vm-main");
    expect(said(await call("vm-act", { Digits: "7" }, `b=${ownerBox}&m=new&v=${m2}`))[0]).toBe("Message erased.");
  });
});
