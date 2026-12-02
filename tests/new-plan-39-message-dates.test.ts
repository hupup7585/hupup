import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* New plan item 39 (Abraham, Dec 2, 2026): dates in texts and emails, English or English and Hebrew, per message.
   Empty = English everywhere, exactly as today (R5). */
import { messageDate } from "@/lib/dual-date";
import { MESSAGE_DATE_LIST, anyHebrew, hebrewOn, parseMessageDates } from "@/lib/message-dates";
import { paidSummary, paidSummaryText } from "@/lib/paid-summary";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { featureSwitches } from "@/lib/feature-switches";

const day = { order: { id: 1, eventDate: "2026-11-08", pickupDate: "2026-11-09", deliveryTime: "10:00 AM", status: "PAID", paidCents: 1000, totalCents: 1000, subtotalCents: 1000, deliveryAddress: "1 Main St" }, items: [{ qty: 1, name: "Castle" }], services: [] };

describe("dates in messages", () => {
  it("English everywhere by default (R5)", () => {
    expect(SETTING_DEFAULTS.messageDates).toBe("");
    for (const m of MESSAGE_DATE_LIST) expect(hebrewOn(m.id, "")).toBe(false);
    expect(paidSummaryText(paidSummary("1001", [day] as never, SETTING_DEFAULTS as never))).toContain("Delivery: Sunday, November 8, 10:00 AM");
  });
  it("one message can show English and Hebrew; the others stay English", () => {
    const raw = JSON.stringify({ paid_summary: "both" });
    expect(hebrewOn("paid_summary", raw)).toBe(true);
    expect(hebrewOn("payment_received", raw)).toBe(false);
    const text = paidSummaryText(paidSummary("1001", [day] as never, { ...SETTING_DEFAULTS, messageDates: raw } as never));
    expect(text).toContain(`Delivery: ${messageDate("2026-11-08", true)}`);
    expect(text).toContain(" / ");
    expect(anyHebrew(raw)).toBe(true);
    expect(featureSwitches({ ...SETTING_DEFAULTS, messageDates: raw } as never).find((f) => f.id === "hebrew_dates")?.state).not.toBe(featureSwitches().find((f) => f.id === "hebrew_dates")?.state);
  });
  it("bad values are refused", () => {
    expect(parseMessageDates(JSON.stringify({ paid_summary: "hebrew" })).ok).toBe(false);
    expect(parseMessageDates(JSON.stringify({ nope: "both" })).ok).toBe(false);
    expect(hebrewOn("paid_summary", "{bad")).toBe(false);
  });
  it("each message reads its own choice", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain('dateFor("phone_pay_link")');
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain('dateFor("staff_pay_link")');
    expect(readFileSync("src/app/admin/(app)/orders/actions.ts", "utf8")).toContain('dateFor("staff_pay_link")');
    const pr = readFileSync("src/lib/payment-result.ts", "utf8");
    expect(pr.match(/dateFor\("payment_received"\)/g)).toHaveLength(2);
    expect(pr).toContain('dateFor("owner_paid")');
    expect(readFileSync("src/app/admin/(app)/message-triggers/page.tsx", "utf8")).toContain('{ id: "dates", label: "Dates" }');
  });
});
