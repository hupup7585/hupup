import { describe, expect, it } from "vitest";
import { SCREENS } from "@/lib/ivr/screens";
import { ZIP_MENU_KEYS } from "@/lib/ivr/flow";

/* Deep check Nov 30 15:00 C10: Admin > Phone > Screens showed keys the code uses as "Not used" (the zip menu's 1-6, the
   item and address lists, 1 on closed-offer / date-confirm / phone-heard, 1 and 2 on taken-size), so an Owner key added
   there silently replaced a built key with no "(used now: this changes it)" warning. */
describe("C10: every key a screen's code handles is listed", () => {
  it("the zip menu lists every zip key and 7", () => {
    for (const k of [...Object.keys(ZIP_MENU_KEYS), "7"]) expect(SCREENS["addr-zip"].keys).toContain(k);
  });
  it.each([
    ["closed-offer", "12"],
    ["date-ask", "12"],
    ["taken-size", "012"],
    ["phone-heard", "12"],
    ["addr-found", "123456789"],
    ["category", "0123456789"],
    ["balloons", "012"],
  ])("%s uses %s", (screen, keys) => {
    for (const k of keys) expect(SCREENS[screen].keys).toContain(k);
  });
});
