import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, items 17-20: values written inside spoken lines follow Admin.
   17: delivery prices linked to the lines that say them (pricesFromCatalogInLines, off = today).
   18: the hours linked to the whole key 7 recording too (hoursLineFromSchedule, off = today).
   19: the payment link hold minutes: already caught by the recording flags (tests/recording-default-value.test.ts).
   20: the texting number (textingNumber) and the deleted voicemail days: drafts with the Admin value, played only when
       the value is not the one the approved line says and once Abraham approves the words. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import twilio from "twilio";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { defaultLinks, deliveryChargesWords, recordingFlags } from "@/lib/recording-flags";
import { _consentStoppedForTests } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const flagged = async () => recordingFlags((await getSettings()) as never).map((f) => `${f.slot}|${f.source}`);
const stopped = (prompts: Record<string, unknown> = {}) => {
  const vr = new twilio.twiml.VoiceResponse();
  return _consentStoppedForTests(vr, prompts as never).then(() => vr.toString());
};

describe("items 17 and 18: prices and hours inside recorded lines", () => {
  it("defaults are today's: off, and the starting links unchanged", () => {
    expect([D.pricesFromCatalogInLines, D.hoursLineFromSchedule]).toEqual([false, false]);
    expect(defaultLinks().find((l) => l.source === "setting:hoursSchedules")!.slots).toEqual(["key7_cs_hours", "book_r3c"]);
    // P15 (Abraham, Dec 3, 2026): key 7 read from pieces is on, so a delivery price change alerts Abraham by default
    expect(defaultLinks().some((l) => l.source.startsWith("setting:delivery"))).toBe(true);
    expect(defaultLinks({ ...D, key7DeliveryFromPieces: false } as never).some((l) => l.source.startsWith("setting:delivery"))).toBe(false);
  });
  it("off: a delivery price change flags nothing", async () => {
    await saveSetting("key7DeliveryFromPieces" as never, false as never); // P15 off: the rule before it
    await saveSetting("deliveryBounceKjCents", "1200");
    expect((await flagged()).filter((f) => f.includes("delivery"))).toEqual([]);
    await saveSetting("deliveryBounceKjCents", "1000");
    await saveSetting("key7DeliveryFromPieces" as never, true as never);
  });
  it("on: a delivery price change flags the delivery charges line and the whole key 7 recording", async () => {
    await saveSetting("pricesFromCatalogInLines", true);
    await saveSetting("deliveryBounceKjCents", "1200");
    expect(await flagged()).toEqual(expect.arrayContaining(["delivery_charges|setting:deliveryBounceKjCents", "whole_hours|setting:deliveryBounceKjCents"]));
  });
  it("PH-23: the new words change only that price (the paddle boats' same 10 dollars stays)", async () => {
    expect(deliveryChargesWords({})).toBe(PROMPTS.delivery_charges.text);
    const f = recordingFlags((await getSettings()) as never).find((x) => x.slot === "delivery_charges" && x.source === "setting:deliveryBounceKjCents");
    expect(f?.newWords ?? deliveryChargesWords({ deliveryBounceKjCents: "1200" })).toContain("Bounce houses: $12 in Kiryas Joel");
    const w = deliveryChargesWords({ deliveryBounceKjCents: "1200" });
    expect(w).toContain("Paddle boats: $10 in Kiryas Joel");
    expect(deliveryChargesWords({ deliveryExtraBoatCents: "750" })).toContain("plus $7.50 for each extra boat");
    if (f?.newWords) expect(f.newWords).toContain("Paddle boats: $10 in Kiryas Joel");
    await saveSetting("deliveryBounceKjCents", "1000");
    await saveSetting("pricesFromCatalogInLines", false);
  });
  it("hours on: the whole key 7 recording is linked to the Hours page too", () => {
    expect(defaultLinks({ hoursLineFromSchedule: true }).find((l) => l.source === "setting:hoursSchedules")!.slots).toContain("whole_hours");
  });
});

describe("item 20: the texting number and the deleted voicemail days", () => {
  it("drafts with the value, waiting for Abraham", () => {
    const P = PROMPTS as unknown as Record<string, { text: string; pending?: boolean }>;
    expect(P.consent_stopped_number.text).toContain("{number}");
    expect(P.vm_deleted_count_days.text).toContain("{days}");
    expect([P.consent_stopped_number.pending, P.vm_deleted_count_days.pending]).toEqual([true, true]);
    expect(D.textingNumber).toBe("+18454157585");
  });
  it("today's number: the approved line", async () => {
    expect(await stopped({ consent_stopped_number: { approvedAt: new Date() } })).toContain("8 4 5 4 1 5 7 5 8 5");
  });
  it("a new number: the approved line until the draft is approved, then the new digits", async () => {
    await saveSetting("textingNumber", "(845) 555-0123");
    expect(await stopped()).toContain("8 4 5 4 1 5 7 5 8 5");
    const xml = await stopped({ consent_stopped_number: { approvedAt: new Date() } });
    expect(xml).toContain("text the word START to 8 4 5 5 5 5 0 1 2 3");
    await saveSetting("textingNumber", "+18454157585");
  });
});
