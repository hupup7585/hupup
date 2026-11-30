import { describe, expect, it } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:25 PM ET (sent by Hark): pay_link_sent (Box 146) gets his exact new words, the whole
 * recording at hold minutes 10 (10:17 PM rule: its stored value is 10); a different setting plays the split pieces. And
 * decision 7 (yes): catalog_bye, whole_catalog_emailed and voicemail_none play their lead words plus the shared
 * goodbye_bye_for_now, each with its own lead-word slot.
 */
import { readFileSync } from "node:fs";
import { PROMPTS, BYE_FULL_RECORDINGS, byeLead } from "@/lib/ivr/prompts";
import { SPLIT_LINES } from "@/lib/recording-flag-play";
import { MADE_WITH_DEFAULTS, recordingValues, valueKey } from "@/lib/recording-flags";
import { allSlots } from "@/lib/recording-slots";

const NEW = "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next ten minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!";

describe("pay_link_sent (10:25 PM)", () => {
  it("the exact new words, and the split pieces", () => {
    expect(PROMPTS.pay_link_sent.text).toBe(NEW);
    expect(SPLIT_LINES.pay_link_sent.original).toBe(NEW);
    const parts = SPLIT_LINES.pay_link_sent.parts.map((p) => ("key" in p ? `${p.key}=${p.text}` : "{minutes}"));
    expect(parts).toEqual([
      "piece:pay_link_sent_start=Done! We just sent you your payment link. Please complete your payment to keep your booking reserved",
      "piece:within_the_next=within the next",
      "{minutes}",
      "piece:minutes=minutes.",
      "piece:pay_link_sent_end=Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!",
    ]);
  });
  it("its whole recording is the one made at 10 minutes", () => {
    expect(MADE_WITH_DEFAULTS[valueKey("pay_link_sent", "setting:phoneLinkHoldMinutes")]).toBe("10");
    expect(recordingValues({ recordingValues: "{}" })[valueKey("pay_link_sent", "setting:phoneLinkHoldMinutes")]).toBe("10");
  });
  it("approved: every slot's exact text is confirmed (migration 0109), so Hark can upload", () => {
    const sql = readFileSync("drizzle/0109_pay_link_sent_words.sql", "utf8");
    expect(sql).toContain(`('pay_link_sent', '${NEW}'`);
    for (const p of SPLIT_LINES.pay_link_sent.parts) if ("key" in p) expect(sql).toContain(`('${p.key}', '${p.text}'`);
  });
});

describe("decision 7: lead words + the shared Bye for now", () => {
  it("catalog_bye, whole_catalog_emailed and voicemail_none are split, each with a lead-word slot", () => {
    const slots = new Map(allSlots([], {}, []).map((s) => [s.key, s.text]));
    for (const k of ["catalog_bye", "whole_catalog_emailed", "voicemail_none"] as const) {
      expect(BYE_FULL_RECORDINGS).not.toContain(k);
      const lead = byeLead(PROMPTS[k].text);
      expect(lead, k).not.toBeNull();
      expect(slots.get(`${k}#lead`), k).toBe(lead);
    }
    expect(slots.get("catalog_bye#lead")).toBe("Thank you for calling Hup Up Attractions!");
    expect(slots.get("voicemail_none#lead")).toBe("We did not get a message. Please call back anytime.");
  });
});
