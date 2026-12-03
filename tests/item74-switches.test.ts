import { describe, expect, it } from "vitest";
import { featureSwitches } from "@/lib/feature-switches";

/* Item 74 (new plan, Abraham, Dec 2, 2026): every "not active yet" switch is listed with its state, what it does and what
   it waits for, the new items 40-46 included. Being listed never turns anything on. */
describe("Item 74: the switches list", () => {
  it("lists the new not-connected parts, all off", () => {
    const list = featureSwitches();
    // Books request B-20 (Dec 3, 2026): the deposit is connected; it stays Off until the Owner turns it on with approved words
    expect(list.find((x) => x.id === "deposit")!.state).toBe("Off");
    for (const id of ["item_type_extras", "phone_booking_window", "rental_rules", "order_prefix", "pronunciation", "required_addons_web_phone", "draft_words"]) {
      const s = list.find((x) => x.id === id)!;
      expect(s).toBeTruthy();
      expect(s.state).not.toBe("On");
      expect(s.waitsFor).toMatch(/Needs Claude to connect/);
    }
    expect(list.find((x) => x.id === "pronunciation")?.state).toBe("On"); // deep check A-25: connected
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
  });
});

describe("item 74 audit (Dec 2, 2026): a switch saved as text shows its real state", async () => {
  const { featureSwitches } = await import("@/lib/feature-switches");
  const state = (s: Record<string, unknown>, id: string) => featureSwitches(s).find((x) => x.id === id)!.state;
  it("\"false\" is Off and \"true\" is On, like the features read them", () => {
    expect(state({ offerThuSunOn: "false" }, "offer_thu_sun")).toBe("Off");
    expect(state({ offerThuSunOn: "true" }, "offer_thu_sun")).toBe("On");
    expect(state({ offerThuSunOn: true }, "offer_thu_sun")).toBe("On");
    expect(state({ liveRefundsOn: "no" }, "live_refunds")).toBe("Off");
  });
});
