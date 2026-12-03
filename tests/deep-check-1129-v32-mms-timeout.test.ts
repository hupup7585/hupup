import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";

/* Deep check 14:58 V32 (Nov 29, 2026): a picture text that hit a timeout (no answer from Twilio) was always resent as
 * plain words, so a customer whose picture text Twilio had in fact taken got the catalog twice. Now Twilio is asked
 * first: taken = kept, never resent; not there = the plain words, as before; Twilio can't be asked = not resent.
 * A clear refusal from Twilio (an error number, e.g. 11200) still sends the plain words straight away.
 * Whole simulated calls: key 8, text, this number. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAv32", fromNumber: "+18455550132", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  log: [] as { to: string; body: string; media?: string[]; sid: string }[],
  seq: 0,
  mode: "ok" as "ok" | "timeout-taken" | "timeout-lost" | "timeout-nolog" | "refused",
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
        if (withPicture && h.mode === "refused") throw Object.assign(new Error("Media fetch failed"), { code: 11200, status: 400 });
        if (withPicture && h.mode.startsWith("timeout")) {
          // Twilio took it (it goes out) but our side never heard back
          if (h.mode === "timeout-taken") h.log.push({ to: p.to, body: p.body, media: p.mediaUrl, sid: `SMtaken${++h.seq}` });
          throw Object.assign(new Error("socket hang up"), { code: "ETIMEDOUT" });
        }
        const sid = `SMv32x${++h.seq}`;
        h.log.push({ to: p.to, body: p.body, media: p.mediaUrl, sid });
        return { sid, status: "queued" };
      },
      list: async (q: { to: string }) => {
        if (h.mode === "timeout-nolog") throw new Error("Twilio unreachable");
        return h.log.filter((m) => m.to === q.to).map((m) => ({ sid: m.sid, body: m.body, status: "sent" }));
      },
    },
  }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";

let FROM = "+18455550132";
let n = 0;
let SID = "CAv32";
const call = (action: string, body: Record<string, string> = {}, query = "") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: SID, ...body }, callSid: SID, from: FROM });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => plain(m[1]));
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

describe("V32: a picture text with no answer from Twilio is never sent twice", () => {
  it("timeout, but Twilio took it: the caller gets the picture text once, no plain copy; the row keeps Twilio's id", async () => {
    h.mode = "timeout-taken";
    const done = await catalogByText();
    expect(pictureCopies()).toHaveLength(1);
    const pictureBody = pictureCopies()[0].body;
    // no second copy of the picture message's words without the picture
    expect(toCaller().filter((m) => m.body === pictureBody && !m.media?.length)).toHaveLength(0);
    expect(said(done)).toEqual([PROMPTS.catalog_texted.text, PROMPTS.catalog_back_to_menu.text, "Thank you for calling Hup Up Attractions!", "Bye for now!"]); // Nov 30, 2026, 12:29 AM ET: the 4 pieces
    const rows = await pictureRowsWords();
    expect(rows.find((r) => (r.mediaUrls ?? []).length)?.twilioSid).toBe(pictureCopies()[0].sid);
  });

  it("timeout and Twilio has nothing: the plain words go out once, as before", async () => {
    h.mode = "timeout-lost";
    const done = await catalogByText();
    expect(pictureCopies()).toHaveLength(0);
    // Deep check Nov 30 06:00 A26: this catalog picture has no words, so there is no plain copy to send (an empty text,
    // which Twilio refuses with 21602); only the words message reaches the caller
    expect(toCaller()).toHaveLength(1);
    expect(said(done)).toEqual([PROMPTS.catalog_texted.text, PROMPTS.catalog_back_to_menu.text, "Thank you for calling Hup Up Attractions!", "Bye for now!"]); // Nov 30, 2026, 12:29 AM ET: the 4 pieces
  });

  it("timeout and Twilio's log can't be read: not resent, the row says why", async () => {
    h.mode = "timeout-nolog";
    await catalogByText();
    expect(toCaller()).toHaveLength(1); // only the first message (no picture)
    const rows = await pictureRowsWords();
    const pic = rows.find((r) => (r.mediaUrls ?? []).length)!;
    expect(pic.status).toBe("failed");
    expect(pic.errorMessage).toMatch(/not sent again/);
  });

  it("a clear refusal from Twilio (11200) still sends the plain words straight away", async () => {
    h.mode = "refused";
    const done = await catalogByText();
    expect(pictureCopies()).toHaveLength(0);
    expect(toCaller()).toHaveLength(1); // A26: no empty plain copy of a picture with no words
    const rows = await pictureRowsWords();
    expect(rows.some((r) => r.status === "failed" && r.errorCode === "11200")).toBe(true);
    expect(said(done)).toEqual([PROMPTS.catalog_texted.text, PROMPTS.catalog_back_to_menu.text, "Thank you for calling Hup Up Attractions!", "Bye for now!"]); // Nov 30, 2026, 12:29 AM ET: the 4 pieces
  });
});
