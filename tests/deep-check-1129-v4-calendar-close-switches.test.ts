import { describe, expect, it } from "vitest";
import { hoursDefaults } from "@/lib/business-hours";
import { lineOpen, loadHours, type LineId } from "@/lib/hours-schedule";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V4 (side effect of the T14 / U6 fix): Admin's "close Chol Hamoed" and "close
   Chanukah" calendar switches no longer closed the ringing lines or the office (customer service rang, key 7 said open)
   while "today" said Closed today. A day closed by such a switch is closed all day; Shabbes and Yom Tov still open
   again by the clock once they are over (T14). */
const S = hoursDefaults();
const opens = (id: LineId, iso: string, s: typeof S) => lineOpen(loadHours(s), id, new Date(iso), s);

describe("V4 Admin calendar close switches close the lines", () => {
  it("Chol Hamoed Pesach, Mon Apr 26, 2027, 2 PM: open with the switch off, closed with it on", () => {
    expect(opens("office", "2027-04-26T18:00:00Z", S)).toBe(true);
    const on = { ...S, closeCholHamoed: "yes" } as typeof S;
    expect(opens("office", "2027-04-26T18:00:00Z", on)).toBe(false);
    expect(opens("cs", "2027-04-26T18:00:00Z", on)).toBe(false);
  });
  it("Chanukah, Mon Dec 7, 2026, 2 PM: closed with 'close Chanukah' on", () => {
    expect(opens("office", "2026-12-07T19:00:00Z", S)).toBe(true);
    const on = { ...S, closeChanukah: "yes" } as typeof S;
    expect(opens("office", "2026-12-07T19:00:00Z", on)).toBe(false);
  });
  it("T14 as changed Nov 30, 2026 (12:53 AM ET): 9 PM after Yom Kippur (Mon Oct 11, 2027) is like Saturday night", () => {
    expect(opens("cs", "2027-10-12T01:00:00Z", S)).toBe(opens("cs", "2027-10-17T01:00:00Z", S));
  });
});
