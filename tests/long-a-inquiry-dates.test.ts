import { describe, expect, it } from "vitest";
import { checkInquiry } from "@/lib/inquiries";
import { todayISO } from "@/lib/dates";
import { addDaysISO } from "@/lib/jewish-calendar";

/* Long list A (Dec 3, 2026): the inquiry form's event date is a real day, today or later (New York). */
const base = { name: "A", phone: "8455550100", interest: "Bounce house" };
describe("inquiry event date", () => {
  it("refuses an impossible or past day; takes today and later; empty is fine", () => {
    expect(checkInquiry("contact", { ...base, eventDate: "2027-02-30" })).toMatchObject({ ok: false, field: "eventDate" });
    expect(checkInquiry("contact", { ...base, eventDate: addDaysISO(todayISO(), -1) })).toMatchObject({ ok: false, field: "eventDate" });
    expect(checkInquiry("contact", { ...base, eventDate: todayISO() }).ok).toBe(true);
    expect(checkInquiry("contact", { ...base, eventDate: addDaysISO(todayISO(), 30) }).ok).toBe(true);
    expect(checkInquiry("contact", base).ok).toBe(true);
  });
});

describe("the date picker offers no past days", () => {
  it("the page passes today (New York) as the lowest date", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/contact/InquiryPage.tsx", "utf8")).toContain("today={todayISO()}");
    expect(readFileSync("src/app/contact/InquiryForm.tsx", "utf8")).toContain('{ type: "date", min: today }');
  });
});
