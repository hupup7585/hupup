import { beforeAll, describe, expect, it, vi } from "vitest";

/* Decided item P83 (Abraham, Nov 10, 2026): after pound, 1 send, 2 listen, 3 re-record (the decision, on for every box).
   Alternative per box on Admin > Phone > Voicemail Boxes: review off = pound sends the message at once. Hanging up
   always sends it (today). Simulated calls. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { parseVmBoxRules } from "@/lib/vm-box-rules";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550683" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const recorded = (sid: string, rec: string, box: number) => call(sid, "vm-recorded", { Digits: "#", RecordingSid: rec, RecordingUrl: `https://api.twilio.com/rec/${rec}`, RecordingDuration: "5" }, { b: String(box), x: "0" });
let box = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [b] = await db.select().from(schema.voicemailBoxes).limit(1);
  box = b?.id ?? (await db.insert(schema.voicemailBoxes).values({ name: "Main" }).returning())[0].id;
});

describe("P83: review before sending", () => {
  it("decided: pound goes to send, listen, record again; nothing sent yet", async () => {
    await call("CAp83a", "incoming");
    expect(redirect(await recorded("CAp83a", "RE83a", box))).toBe("vm-options");
    const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "RE83a"));
    expect(v.state).toBe("reviewing");
  });
  it("review off for the box: pound sends it at once, with the sent line", async () => {
    await saveSetting("vmBoxRules" as never, JSON.stringify({ boxes: { [String(box)]: { review: false } } }) as never);
    await call("CAp83b", "incoming");
    const x = await recorded("CAp83b", "RE83b", box);
    expect(x).toContain(PROMPTS.vm_sent.text.slice(0, 40));
    expect(x).toContain("<Hangup/>");
    const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "RE83b"));
    expect(v.state).toBe("submitted");
  });
  it("the box rule keeps only review: false (blank = the decision)", () => {
    expect(parseVmBoxRules(JSON.stringify({ boxes: { "1": { review: false } } })).boxes["1"]).toEqual({ review: false });
    expect(parseVmBoxRules(JSON.stringify({ boxes: { "1": { review: true } } })).boxes["1"]).toBeUndefined();
  });
});

describe("P83: the Voicemail Boxes page saves the switch", () => {
  it("the form marks the field, so a form without it keeps the decision", async () => {
    const { readFileSync } = await import("node:fs");
    const act = readFileSync("src/app/admin/(app)/phone/settings/voicemail-boxes/actions.ts", "utf8");
    expect(act).toContain('form.get("reviewShown") === "1" && form.get("review") !== "on"');
    const page = readFileSync("src/app/admin/(app)/phone/settings/voicemail-boxes/page.tsx", "utf8");
    expect(page).toContain('name="reviewShown" value="1"');
    expect(page).toContain("Review Before Sending (Default On)");
  });
});
