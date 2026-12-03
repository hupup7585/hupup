import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* New plan (Rental spec 10.3, Website-First p.8): speech is never final for dates, addresses, quantities or amounts;
   critical details are read back and confirmed by a key. Audit, Dec 3, 2026: the steps that read speech, and how each
   is confirmed. A new step reading speech fails here until it is added with its confirmation. */
const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
const steps = [...flow.matchAll(/^ {2}(?:async )?"([a-z0-9-]+)"\(ctx/gm)].map((m) => ({ name: m[1], at: m.index! }));
const stepAt = (i: number) => [...steps].reverse().find((s) => s.at < i)?.name ?? "(helper)";
const readsSpeech = new Set([...flow.matchAll(/ctx\.body\.(?:Stable|Unstable)?SpeechResult/g)].map((m) => stepAt(m.index!)));

const CONFIRMED: Record<string, string> = {
  heard: "name, street, email, unit: each read back with the 1 confirms / 2 again ending; the unit in the whole-address read-back (addr-readback)",
  "stt-check": "the same read-back and confirm ending as heard",
  "catalog-stt-check": "the catalog email read back, then keys (PH-20)",
  "speech-partial": "keeps partial words only; heard confirms them",
  "hall-heard": "PH-28 (off): the hall found is read with the shared confirm ending or a key per hall (hall-pick)",
  "pay-consent-answer": "a yes/no consent answer with its exact words recorded; no date, address, quantity or amount",
  "catalog-said": "the catalog email said in parts, read back, then the confirm keys (PH-20)",
  "vm-transcription": "code after the last step (the step runner only checks that something was said or pressed; no value is used)",
  "(helper)": "recordPhoneConsent: stores what was said with a consent answer",
};

describe("speech is never final for critical details", () => {
  it("every step that reads speech is on the audited list with its confirmation", () => {
    expect([...readsSpeech].filter((s) => !(s in CONFIRMED))).toEqual([]);
  });
  it("dates, quantities and amounts are keys only", () => {
    for (const s of ["date", "date-heard", "date-ask", "qty", "remove-qty-choice", "finalize", "readback"]) expect(readsSpeech.has(s), s).toBe(false);
  });
  it("the street heard by voice goes to its read-back with a key confirm, never straight into the order", () => {
    expect(flow).toContain('return back(vr, "addr-street-rb", { m: "v" });');
  });
});
