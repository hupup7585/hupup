import { describe, expect, it } from "vitest";
import { mutzeDeliveryAt, rabbeinuTamAt, shabbesEndsAt } from "@/lib/staff-mutze";

/* Item 24 / 28.2 (Abraham, Nov 29, 2026, 10:29 PM, final): "We deliver for Mutze Shabbes on Saturday night around two
 * and a half hours after zman Rabbeinu Tam." Rabbeinu Tam in Monroe (72 minutes after sunset) + the Admin minutes
 * (150 to start), rounded to the nearest 5 minutes. Hark's example: Saturday Dec 5, 2026, Rabbeinu Tam 5:40 PM -> about
 * 8:10 PM (order 1094 showed "delivery from 7:12 PM": nightfall + 120 before). */
const S = {} as never; // the Admin defaults (Monroe, 150 minutes)
const et = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

describe("Mutze Shabbes delivery: Rabbeinu Tam + 150 minutes, rounded to 5", () => {
  it("Saturday Dec 5, 2026: Rabbeinu Tam about 5:40 PM, delivery 8:10 PM (it said 7:12 PM before)", () => {
    expect(et(rabbeinuTamAt("2026-12-05", S))).toMatch(/^5:(39|40|41) PM$/);
    expect(et(mutzeDeliveryAt("2026-12-05", S))).toBe("8:10 PM");
    expect(et(new Date(shabbesEndsAt("2026-12-05", S).getTime() + 120 * 60_000))).toBe("7:12 PM"); // order 1094: nightfall + 120 (the old customer-side 120 minutes)
  });
  it("always on a 5-minute mark, and the Admin minutes change it", () => {
    for (const sat of ["2026-12-12", "2027-01-09", "2027-06-12"]) expect(mutzeDeliveryAt(sat, S).getTime() % 300_000, sat).toBe(0);
    const two = mutzeDeliveryAt("2026-12-05", { staffMutzeDeliveryAfterMin: "120" } as never);
    expect(et(two)).toBe("7:40 PM");
  });
});

describe("items 26 / 28.2: the two approved phone slots", async () => {
  const { PROMPTS } = await import("@/lib/ivr/prompts");
  const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
  it("delivery_someone_home: exactly Abraham's words, one shared sentence with the texts and emails", () => {
    expect(DELIVERY_SOMEONE_HOME).toBe("Please make sure someone is home to receive it.");
    expect(PROMPTS.delivery_someone_home.text).toBe(DELIVERY_SOMEONE_HOME);
  });
  it("mutze_delivery_lead: the approved words with the time filled in", () => {
    expect(PROMPTS.mutze_delivery_lead.text).toBe("For Mutze Shabbes, we will deliver your rental on Saturday night, starting about two and a half hours after the zman, at {time}.");
    expect(PROMPTS.mutze_delivery_lead.vars).toEqual(["time"]);
  });
});
