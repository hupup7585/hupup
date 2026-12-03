import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V47 (check of V32's d983d88, live): after a timeout the phone asks Twilio's log whether
 * the picture text was taken, but asked only for texts with a "date sent" (dateSentAfter). Twilio sets that date only once
 * the text has gone out; a picture text still queued when our side timed out was not found and was sent a second time as
 * plain words. Whole simulated call: key 8, text, this number; Twilio takes the picture text and it is still queued. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAv32", fromNumber: "+18455550132", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  log: [] as { to: string; body: string; media?: string[]; sid: string; dateSent: Date | null; dateCreated: Date }[],
  seq: 0,
  mode: "ok" as "ok" | "timeout-queued",
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: {
      create: async (p: { to: string; body: string; mediaUrl?: string[] }) => {
        const withPicture = Boolean(p.mediaUrl?.length);
        if (withPicture && h.mode === "timeout-queued") {
          // Twilio took it and it is still queued (no date sent yet), but our side never heard back
          h.log.push({ to: p.to, body: p.body, media: p.mediaUrl, sid: `SMqueued${++h.seq}`, dateSent: null, dateCreated: new Date() });
          throw Object.assign(new Error("socket hang up"), { code: "ETIMEDOUT" });
        }
        const sid = `SMv47x${++h.seq}`;
        h.log.push({ to: p.to, body: p.body, media: p.mediaUrl, sid, dateSent: new Date(), dateCreated: new Date() });
        return { sid, status: "queued" };
      },
      // as Twilio does: a dateSentAfter filter leaves out texts not sent yet
      list: async (q: { to: string; dateSentAfter?: Date }) =>
        h.log
          .filter((m) => m.to === q.to && (!q.dateSentAfter || (m.dateSent !== null && m.dateSent > q.dateSentAfter)))
          .map((m) => ({ sid: m.sid, body: m.body, status: m.dateSent ? "sent" : "queued", dateCreated: m.dateCreated })),
    },
  }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

let FROM = "+18455550132";
let n = 0;
let SID = "CAv32";
const call = (action: string, body: Record<string, string> = {}, query = "") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: SID, ...body }, callSid: SID, from: FROM });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const env = { ...process.env };
const picture = "https://hupup.example/api/catalog-photo/catalog/page1.jpg";

/** One whole key 8 call: menu choice 1 (text), then 1 (this number). */
async function catalogByText() {
  await call("catalog-choice", { Digits: "1" });
  const done = plain(await call("tx-which-choice", { Digits: "1" }, "p=cat"));
  // Hotline A item 5: the picture texts go out just after the call step answers; wait for the picture row to settle
  await vi.waitFor(async () => {
    const rows = await db.select().from(schema.messages);
    const pic = rows.find((m) => m.direction === "out" && m.contactPhone === FROM && (m.mediaUrls ?? []).length);
    expect(pic && !["sending", "submitting", "held"].includes(pic.status)).toBe(true);
  });
  return done;
}
const toCaller = () => h.log.filter((m) => m.to === FROM);
const pictureCopies = () => toCaller().filter((m) => m.media?.includes(picture));
const pictureRowsWords = async () => {
  const rows = await db.select().from(schema.messages);
  return rows.filter((m) => m.direction === "out" && m.contactPhone === FROM);
};

beforeAll(async () => {
  Object.assign(process.env, { PUBLIC_BASE_URL: "https://hupup.example", VERCEL_ENV: "production", TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: "test", TWILIO_MESSAGING_SERVICE_SID: "MGtest", TWILIO_PHONE_NUMBER: "+18454157585" });
  await saveSetting("catalogTextPicture1", "/api/catalog-photo/catalog/page1.jpg");
});
beforeEach(async () => {
  h.log.length = 0;
  h.session.data = {};
  FROM = `+1845555014${n++}`; // text records are kept 24 months (no deletes): a new number per call
  h.session.fromNumber = FROM;
  SID = `CAv32n${n}`; // one call each
  h.session.callSid = SID;
});
afterAll(() => {
  for (const k of ["VERCEL_ENV", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_MESSAGING_SERVICE_SID", "TWILIO_PHONE_NUMBER"]) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
});

describe("V47: a queued picture text after a timeout is found, never sent twice", () => {
  it("Twilio took the picture text, still queued: the caller gets it once, no plain copy; the row keeps Twilio's id", async () => {
    h.mode = "timeout-queued";
    await catalogByText();
    expect(pictureCopies()).toHaveLength(1);
    const pictureBody = pictureCopies()[0].body;
    expect(toCaller().filter((m) => m.body === pictureBody && !m.media?.length)).toHaveLength(0);
    const rows = await pictureRowsWords();
    expect(rows.find((r) => (r.mediaUrls ?? []).length)?.twilioSid).toBe(pictureCopies()[0].sid);
  });
});
