import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Board item 15 (Abraham's 8:41 PM test call, check 1): the Recordings page lists every piece a booking call still says
   in the computer voice. Every slot gets a finished recording on the line except three; the list shows exactly those
   three, and a whole simulated booking call says exactly those in the computer voice and nothing else. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { db, schema } from "@/lib/db";
import { PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";
import { computerVoiceList } from "@/lib/computer-voice-list";
import { slotsWithStatus } from "@/lib/slot-status";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

let missing: string[] = [];
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
  const [soft] = (await db.select().from(schema.products)).filter((p) => p.name === "Soft Hop");
  missing = ["word:dollars", "box18_book#1", `item:${soft.id}`];
  // a finished upload for every slot and every phone line, put on the line ("Use this one"), except the three
  const keys = new Set([...(await slotsWithStatus()).map((s) => s.key), ...Object.keys(PROMPTS).filter((k) => !RETIRED_PROMPTS.has(k) && !k.startsWith("whole_"))]);
  for (const m of missing) keys.delete(m);
  const list = [...keys];
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200);
    const recs = await db.insert(schema.promptRecordings).values(part.map((k) => ({ promptKey: k, source: "upload", fileName: "line.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true }))).returning({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey });
    await db.insert(schema.voicePrompts).values(recs.map((r) => ({ key: r.key, recordingId: r.id }))).onConflictDoNothing();
  }
});

describe("Still the computer voice on a booking call", () => {
  it("the list shows exactly the pieces with no recording on the line", async () => {
    const list = await computerVoiceList();
    expect(list.map((x) => x.key).sort()).toEqual([...missing].sort());
  });
  it("a whole booking call (bounce house list, an item, the date, booked, added) says exactly those in the computer voice", async () => {
    const r = await simulateCall({ sid: "CAcv1", from: "+18455569001", keys: ["1", "1", "1", null, "1", "0202", "1", null], before: () => vi.setSystemTime(new Date(Date.now() + 8000)) } as never);
    expect(r.problems, transcript(r)).toEqual([]);
    const says = r.steps.flatMap((s) => [...s.xml.matchAll(/<Say[^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").trim()));
    const slots = new Map((await slotsWithStatus()).map((s) => [s.key, s.text.trim()]));
    const allowed = missing.map((k) => slots.get(k)!.replace(/[.,]$/, ""));
    // the slot text is the written form for recording ("Soft-Hop"); the voice says the plain words ("Soft Hop")
    const same = (a: string, b: string) => a.replace(/[.,]$/, "").replace(/-/g, " ").toLowerCase() === b.replace(/[.,]$/, "").replace(/-/g, " ").toLowerCase();
    for (const s of says) expect(allowed.some((a) => same(s, a)), `said in the computer voice: "${s}"`).toBe(true);
    // and each missing piece on that path is actually said
    for (const a of allowed) expect(says.some((s) => same(s, a)), `not heard: "${a}"`).toBe(true);
  });
  it("a laser tag booking call and a paddle boat call: nothing in the computer voice outside the list", async () => {
    const slots = new Map((await slotsWithStatus()).map((s) => [s.key, s.text.trim()]));
    const allowed = missing.map((k) => slots.get(k)!);
    const same = (a: string, b: string) => a.replace(/[.,]$/, "").replace(/-/g, " ").toLowerCase() === b.replace(/[.,]$/, "").replace(/-/g, " ").toLowerCase();
    for (const [sid, keys] of [["CAcv2", ["1", "2", "1", null, "1", "0203", "1", null]], ["CAcv3", ["1", "3", null, "1", "0204", "1", null]]] as const) {
      const r = await simulateCall({ sid, from: sid === "CAcv2" ? "+18455569002" : "+18455569003", keys: [...keys], before: () => vi.setSystemTime(new Date(Date.now() + 8000)) } as never);
      expect(r.problems, transcript(r)).toEqual([]);
      const says = r.steps.flatMap((s) => [...s.xml.matchAll(/<Say[^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").trim()));
      for (const s of says) expect(allowed.some((a) => same(s, a)), `${sid} said in the computer voice: "${s}"`).toBe(true);
    }
  });
  // FINDING for the main session (board item 15): welcome back reads the earlier cart's item name word by word
  // ("Maze" "with" "laser" "guns" in the computer voice) instead of the item's own name clip (item:<id>), so even with
  // every recording on the line those words stay the computer voice. Fixed by the main session (this was expected-fail; now a plain test).
  it("welcome back: the earlier cart's item name uses its recorded name clip (fixed by the main session)", async () => {
    const from = "+18455569004";
    await simulateCall({ sid: "CAcv4a", from, keys: ["1", "2", "1", null, "1", "0205", "1", null], before: () => vi.setSystemTime(new Date(Date.now() + 8000)) } as never);
    const r = await simulateCall({ sid: "CAcv4b", from, keys: ["1", null, null], before: () => vi.setSystemTime(new Date(Date.now() + 8000)) } as never);
    const resume = r.steps.filter((x) => x.action === "resume").flatMap((x) => [...x.xml.matchAll(/<Say[^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]));
    expect(resume).toEqual([]);
  });
  it("the Recording text list shows it at the top, with the count and a link to each slot", () => {
    const page = readFileSync("src/app/admin/(app)/phone/prompts/slots/page.tsx", "utf8");
    expect(page).toContain("data-computer-voice-count");
    expect(page).toContain("Still the Computer Voice");
    expect(page).toContain("#slot-${encodeURIComponent(x.key)}");
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/SlotRow.tsx", "utf8")).toContain("id={`slot-${props.slotKey}`}");
  });
});
