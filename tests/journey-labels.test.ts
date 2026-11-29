import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PROMPTS } from "@/lib/ivr/prompts";
import { MAX_WORDS, SHORT_STEP, journeyLines, slotLabel, spokenTypedDate, stepHelp, stepLabel, wordCount } from "@/lib/journey-labels";
import type { JourneyEvent } from "@/lib/call-journey";

/* Abraham, Nov 28, 2026, 11:30 PM: call log lines of at most six words, no technical text in the main line. */
const TECH = /\bbox\s*\d|[a-z]_[a-z]|\d+ recorded|live voice|\b[a-z]+-[a-z]+\b/i;
const catalog: Record<string, string> = Object.fromEntries(Object.entries(PROMPTS).map(([k, v]) => [k, (v as { label: string }).label]));

/** Every phone step (handler) in the phone system. */
function handlerNames(): string[] {
  const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
  const start = src.indexOf("const handlers: Record<string, Handler> = {");
  const names = new Set<string>();
  for (const m of src.slice(start).matchAll(/^ {2}(?:async )?"?([a-zA-Z0-9-]+)"?(?:\(|: )/gm)) names.add(m[1]);
  const vm = readFileSync("src/lib/ivr/vmail.ts", "utf8");
  for (const m of vm.matchAll(/^ {4}(?:async )?"?([a-z0-9-]+)"?\(/gm)) names.add(m[1]);
  names.delete("constructor");
  return [...names];
}

let id = 0;
const ev = (kind: string, label: string, detail: Record<string, unknown> = {}, step: string | null = null): JourneyEvent =>
  ({ id: ++id, callSid: "CA1", kind, label, detail, step, at: new Date("2026-11-28T23:00:00Z") }) as unknown as JourneyEvent;

describe("short call log labels", () => {
  it("every phone step has a short label: at most six words, no technical text", () => {
    const names = handlerNames();
    expect(names.length).toBeGreaterThan(150);
    for (const n of names) {
      const l = stepLabel(n);
      expect(SHORT_STEP[n], n).toBeDefined();
      expect(wordCount(l), `${n}: ${l}`).toBeLessThanOrEqual(MAX_WORDS);
      expect(l, n).not.toMatch(TECH);
    }
  });
  it("every spoken line (slot) has a short name: with 'played', at most six words, no box numbers or slot names", () => {
    for (const k of Object.keys(PROMPTS)) {
      const l = `${slotLabel(k, catalog[k])} played`;
      expect(wordCount(l), `${k}: ${l}`).toBeLessThanOrEqual(MAX_WORDS);
      expect(l, k).not.toMatch(/\bbox\s*\d|[a-z]_[a-z]|\{|\}/i);
    }
  });
  it("Hark's examples from that call", () => {
    const lines = journeyLines(
      [
        ev("step", 'Voice: box154: 8 recorded, live voice: "Rising Joy"'),
        ev("step", "balloon-key", { key: "5" }, "balloon-key"),
        ev("step", "Main menu: key pressed", { key: "1" }, "menu-choice"),
        ev("step", "Main menu key 1: book a rental", { key: "1" }, "menu-choice"),
        ev("step", "Voice: closed_day_intro: 3 recorded, live voice: \"December 5\", \"Shabbes\" | closed_day_get: 4 recorded"),
        ev("step", "Gave a date", { key: "1205" }, "date-heard"),
        ev("step", "No key pressed (waiting)", {}, "idle"),
      ],
      catalog,
    ).map((l) => l.text);
    expect(lines).toEqual([
      "Item details played: Rising Joy",
      "Picked a bounce house: 5",
      "Main menu: Book a rental (1)",
      "Closed day offer played",
      "Date entered: Saturday, December 5",
      "No key pressed",
    ]);
  });
  it("free text lines lose box numbers and stay short; the full text stays in Details", () => {
    const [l] = journeyLines([ev("step", "Box 56: The caller confirmed the whole address and the delivery price for the order")], catalog);
    expect(l.text).not.toMatch(/Box/);
    expect(wordCount(l.text.replace("…", ""))).toBeLessThanOrEqual(MAX_WORDS);
    expect(l.details[0]).toContain("Box 56");
  });
  it("typed dates", () => {
    expect(spokenTypedDate("1205", new Date("2026-11-28T23:00:00Z"))).toBe("Saturday, December 5");
    expect(spokenTypedDate("0105", new Date("2026-11-28T23:00:00Z"))).toBe("Tuesday, January 5"); // next year
    expect(spokenTypedDate("1340", new Date("2026-11-28T23:00:00Z"))).toBeNull();
  });
  it("help explains every label; Details only for the Owner", () => {
    const help = stepHelp();
    for (const l of new Set(Object.values(SHORT_STEP))) expect(help.some((h) => h.label === l), l).toBe(true);
    const page = readFileSync("src/app/admin/(app)/calls/page.tsx", "utf8");
    expect(page).toContain("{owner && (");
    expect(page).toContain('owner={staff.role === "owner"}');
  });
});

describe("board item 4: a card-not-confirmed call", () => {
  it("shows Card payment not confirmed and the staff alert, short", () => {
    const lines = journeyLines(
      [
        ev("step", "Card payment try 1 of 3 started for order #1068", {}),
        ev("step", "Card payment try 1, second look in Sola: unclear", {}),
        ev("step", "pay-unconfirmed", {}, "pay-unconfirmed"),
        ev("step", "pay-unconfirmed-key", { key: "1" }, "pay-unconfirmed-key"),
        ev("step", "Card payment not confirmed: staff alerted to call back", {}),
        ev("step", "Payment link sent by text (order #1068)", {}),
      ],
      catalog,
    ).map((l) => l.text);
    expect(lines).toEqual(["Card payment try 1 started", "Second Sola check: unclear", "Card payment not confirmed", "Card not confirmed: 1", "Staff alerted to call back", "Payment link sent"]);
    for (const l of lines) expect(wordCount(l)).toBeLessThanOrEqual(MAX_WORDS);
  });
});
