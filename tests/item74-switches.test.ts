import { describe, expect, it } from "vitest";
import { featureSwitches } from "@/lib/feature-switches";

/* Item 74 (new plan, Abraham, Dec 2, 2026): every "not active yet" switch is listed with its state, what it does and what
   it waits for, the new items 40-46 included. Being listed never turns anything on. */
describe("Item 74: the switches list", () => {
  it("lists the new not-connected parts, all off", () => {
    const list = featureSwitches();
    for (const id of ["item_type_extras", "phone_booking_window", "rental_rules", "order_prefix", "deposit", "pronunciation", "required_addons_web_phone", "draft_words"]) {
      const s = list.find((x) => x.id === id)!;
      expect(s).toBeTruthy();
      expect(s.state).not.toBe("On");
      expect(s.waitsFor).toMatch(/Needs Claude to connect/);
    }
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
  });
});
