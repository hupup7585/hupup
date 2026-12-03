import { describe, expect, it, vi } from "vitest";

/* Decided items (Abraham's decisions stay the default), batch 1: P14 the year in spoken dates, P17 three-digit dates,
   P62 the someone-home line, P80 the receipt for an email on file. Each alternative is off until the Owner picks it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/clock", async (orig) => ({ ...(await orig<typeof import("@/lib/clock")>()), calendarNow: () => new Date("2026-12-03T17:00:00Z") }));

import { spokenDate, withCallOpts } from "@/lib/ivr/flow";
import { parseDateInput, parseDigitsDate } from "@/lib/ivr/parse";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CHOICE_LABELS } from "@/lib/choice-labels";
import { readFileSync } from "node:fs";

const d = SETTING_DEFAULTS as Record<string, unknown>;

describe("decided defaults stay as Abraham set them", () => {
  it("every batch 1 setting starts at the decision and shows in Admin", () => {
    expect(d.spokenDateYear).toBe("never");
    expect(d.threeDigitDate).toBe("mdd");
    expect(d.someoneHomeLineOn).toBe(true);
    expect(d.receiptKnownEmail).toBe("ask");
    for (const k of ["spokenDateYear", "threeDigitDate", "someoneHomeLineOn", "receiptKnownEmail"]) expect(configDef(k)?.mode, k).toBe("edit");
    for (const k of ["spokenDateYear", "threeDigitDate", "receiptKnownEmail"]) expect(Object.keys((CHOICE_LABELS as Record<string, object>)[k])).toEqual(configDef(k)?.choices);
  });
});

describe("P14: the year in spoken dates", () => {
  it("decided: no year, also for next year", () => {
    expect(spokenDate("2027-01-08")).toBe("Friday, January eighth");
    expect(withCallOpts({ dateYear: "never" }, () => spokenDate("2027-01-08"))).toBe("Friday, January eighth");
  });
  it("next year: the year after the day, only for a later year", () => {
    expect(withCallOpts({ dateYear: "next_year" }, () => spokenDate("2027-01-08"))).toBe("Friday, January eighth, 2027");
    expect(withCallOpts({ dateYear: "next_year" }, () => spokenDate("2026-12-20"))).toBe("Sunday, December twentieth");
  });
});

describe("P17: three-digit dates", () => {
  it("decided: 105 = January 5th", () => {
    const r = parseDigitsDate("105", "2026-12-03");
    expect(r.ok && r.date).toBe("2027-01-05");
  });
  it("reject: three digits are not a date; four still work", () => {
    expect(parseDateInput({ digits: "105" }, "2026-12-03", { threeDigits: "reject" }).ok).toBe(false);
    const r = parseDateInput({ digits: "0105" }, "2026-12-03", { threeDigits: "reject" });
    expect(r.ok && r.date).toBe("2027-01-05");
  });
});

describe("P62 and P80 in the call flow", () => {
  it("someone-home line: on keeps today's rule; off leaves it out", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toMatch(/someoneHomeLineOn !== false;[^\n]*\n\s*if \(homeLine && (?:group\?\.paid|paidNow)/); // paidNow: paid in full, or at the deposit while the phone deposit is live (B-20)
  });
  it("receipt: ask is today's; send skips the question only with an email on file", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8").split('async "receipt-email"')[1].split("\n  },\n")[0];
    expect(src).toContain('if (known && String(((await getSettings()) as Record<string, unknown>).receiptKnownEmail ?? "ask") === "send")');
    expect(src).toContain('sp(g, ctx, "box35_receipt")');
  });
});
