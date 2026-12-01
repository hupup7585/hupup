import { describe, expect, it } from "vitest";
import { parseAddressQuery } from "@/lib/directory-address-query";

/* Deep check Nov 30, 2026 21:00 E3 (Admin New Booking, B5): street names that start with "ste", "unit", "apt" or
   "suite" were read as a unit ("12 Sterling Dr" -> unit "RLING", street "Dr"), so the directory listed every house 12
   on any Drive. The unit word must end there. */
describe("E3 address search: unit words are whole words", () => {
  it.each([
    ["12 Sterling Dr", ["Sterling", "Dr"]],
    ["5 Stern Ave", ["Stern", "Ave"]],
    ["7 Unity Ct", ["Unity", "Ct"]],
    ["3 Apter Rd", ["Apter", "Rd"]],
    ["9 Suiter Ln", ["Suiter", "Ln"]],
    ["10 Steven Pl", ["Steven", "Pl"]],
    ["12 Sterling Dr, Stern Building, Monroe", ["Sterling", "Dr"]],
  ])("%s is a street with no unit", (text, words) => {
    const q = parseAddressQuery(text)!;
    expect(q.unit).toBeNull();
    expect(q.streetWords).toEqual(words);
  });
  it.each([
    ["48 Satmar Dr unit 302", "302"],
    ["48 Satmar Dr apt 302", "302"],
    ["48 Satmar Dr apt302", "302"],
    ["48 Satmar Dr ste. 4", "4"],
    ["48 Satmar Dr #302", "302"],
    ["48 Satmar Drive, unit 302, Kiryas Joel, NY 10950", "302"],
    ["48 Satmar Dr 302", "302"],
  ])("%s keeps its unit", (text, unit) => {
    expect(parseAddressQuery(text)!.unit).toBe(unit);
    expect(parseAddressQuery(text)!.streetWords[0]).toBe("Satmar");
  });
});
