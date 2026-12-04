import { describe, expect, it } from "vitest";

/* A50 / A51 (Complete Rental System checklist p.24): staff texts for new paid bookings and a short-notice alert.
   Both Off (each text costs money); the Owner's own "New paid order" text is unchanged. Staff words only. */
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { bookingAlertPhones, bookingAlertTexts, isShortNotice, shortNoticeHours } from "@/lib/booking-alerts";

const thu = new Date("2026-12-03T17:00:00Z"); // Thursday noon, New York
const base = { orderNumber: "1042", dayWords: "Friday, December 4", totalText: "$250.00", ownerPhone: "+18457777585", now: thu };

describe("A50 / A51: booking texts to staff", () => {
  it("Off to start: no extra texts", () => {
    expect(SETTING_DEFAULTS.bookingAlertPhones).toBe("");
    expect(SETTING_DEFAULTS.shortNoticeAlertHours).toBe("0");
    expect(configDef("shortNoticeAlertHours")?.type).toBe("int");
    expect(bookingAlertTexts(SETTING_DEFAULTS as never, { ...base, eventDate: "2026-12-04" })).toEqual([]);
  });

  it("A51: every listed staff phone gets the new paid order text once; the Owner's own number is not repeated", () => {
    const s = { bookingAlertPhones: "(845) 555-0101\n845-555-0101, +1 845 777 7585, 845-555-0102, nonsense" };
    expect(bookingAlertPhones(s, "+18457777585")).toEqual(["+18455550101", "+18455550102"]);
    expect(bookingAlertTexts(s, { ...base, eventDate: "2026-12-20" })).toEqual([
      { to: "+18455550101", body: "New paid order #1042: $250.00 for Friday, December 4." },
      { to: "+18455550102", body: "New paid order #1042: $250.00 for Friday, December 4." },
    ]);
  });

  it("A50: an order for a day within the hours texts Short notice to the Owner and the staff phones", () => {
    const s = { bookingAlertPhones: "845-555-0101", shortNoticeAlertHours: "24" };
    expect(shortNoticeHours(s)).toBe(24);
    expect(isShortNotice("2026-12-03", thu, 24)).toBe(true); // today
    expect(isShortNotice("2026-12-04", thu, 24)).toBe(true); // tomorrow, within 24 hours
    expect(isShortNotice("2026-12-05", thu, 24)).toBe(false);
    expect(isShortNotice("2026-12-02", thu, 24)).toBe(false); // a past day is never "short notice"
    const texts = bookingAlertTexts(s, { ...base, eventDate: "2026-12-04" });
    expect(texts).toEqual([
      { to: "+18455550101", body: "New paid order #1042: $250.00 for Friday, December 4. Short notice: order #1042 is for Friday, December 4, within 24 hours." },
      { to: "+18457777585", body: "Short notice: order #1042 is for Friday, December 4, within 24 hours." },
    ]);
    expect(bookingAlertTexts({ shortNoticeAlertHours: "24" }, { ...base, eventDate: "2026-12-10" })).toEqual([]);
  });

  it("sent after the Owner's own text, when an order is paid; a failure never stops the payment", () => {
    const src = readFileSync("src/lib/payment-result.ts", "utf8");
    expect(src).toContain("bookingAlertTexts(st,");
    expect(src).toContain('console.error("booking alerts", e)');
  });
});
