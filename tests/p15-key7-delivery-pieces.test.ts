import { beforeAll, describe, expect, it, vi } from "vitest";

/* P15 (Abraham, Dec 3, 2026, 8:35 PM, confirmed 9:30 PM ET): key 7 reads the delivery charges with the CURRENT Admin
   prices: the fixed words from their recorded pieces, each price from the recorded Puck number clips; computer voice
   only for a number with no clip. A price change alerts Abraham (the recording alert). Admin "key7DeliveryFromPieces". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import twilio from "twilio";
import { db, schema } from "@/lib/db";
import { PROMPTS, loadPromptOverrides } from "@/lib/ivr/prompts";
import { _speakForTests } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { defaultLinks } from "@/lib/recording-flags";
import { wordSlotsFor } from "@/lib/spoken-words";

const add = async (k: string) => {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: k, source: "upload", fileName: `${k}.mp3`, contentType: "audio/mpeg", sizeBytes: 1, complete: true }).returning();
  await db.insert(schema.voicePrompts).values({ key: k, recordingId: r.id }).onConflictDoNothing();
};
const speak = async (vars: Record<string, string>) => {
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, await loadPromptOverrides(), "delivery_charges_live", vars);
  return [...vr.toString().matchAll(/<(Play|Say)[^>]*>([^<]*)<\/\1>/g)].map((m) => (m[1] === "Say" ? `say:${m[2]}` : `play:${m[2].replace(/^.*\//, "")}`));
};
const PRICES = { bkj: "10 dollars", bout: "15 dollars", lkj: "15 dollars", lout: "20 dollars", pkj: "10 dollars", pout: "15 dollars", boat: "5 dollars" };

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  // every fixed piece recorded, and the number clips Hark has (twelve, ten, fifteen, twenty, five, dollars)
  const pieces = PROMPTS.delivery_charges_live.text.split(/\{[a-z]+\}/).filter((p) => /[a-z]/i.test(p)).length;
  for (let i = 1; i <= pieces; i++) await add(`delivery_charges_live#${i}`);
  for (const w of [...new Set([...wordSlotsFor("12 dollars")!, ...wordSlotsFor("10 dollars")!, ...wordSlotsFor("15 dollars")!, ...wordSlotsFor("20 dollars")!, ...wordSlotsFor("5 dollars")!])]) await add(w);
});

describe("P15: key 7 delivery charges from pieces and number clips", () => {
  it("on by default; the approved words with the prices as changing parts", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).key7DeliveryFromPieces).toBe(true);
    const filled = PROMPTS.delivery_charges_live.text.replace(/\{(\w+)\}/g, (_, k: string) => `$${PRICES[k as keyof typeof PRICES].split(" ")[0]}`);
    expect(filled).toBe(PROMPTS.delivery_charges.text); // word for word the approved line, today's prices
  });
  it("balloon Kiryas Joel changed from $10 to $12: twelve dollars from the recorded number clips, all recorded", async () => {
    const out = await speak({ ...PRICES, bkj: "12 dollars" });
    expect(out.every((x) => x.startsWith("play:"))).toBe(true);
    expect(out.length).toBeGreaterThan(10);
  });
  it("a price with no number clip (13 dollars): only that number in the computer voice, the rest recorded", async () => {
    const out = await speak({ ...PRICES, bkj: "13 dollars" });
    const said = out.filter((x) => x.startsWith("say:"));
    expect(said).toEqual(["say:thirteen"]);
  });
  it("changed back: all recorded again", async () => {
    expect((await speak(PRICES)).every((x) => x.startsWith("play:"))).toBe(true);
  });
  it("a delivery price change alerts Abraham (the recording alert covers these lines)", () => {
    const links = defaultLinks({}).filter((l) => l.source === "setting:deliveryBounceKjCents");
    expect(links).toHaveLength(1);
    expect(links[0].slots).toContain("delivery_charges_live");
    expect(defaultLinks({ key7DeliveryFromPieces: false }).some((l) => l.source === "setting:deliveryBounceKjCents")).toBe(false);
  });
});
