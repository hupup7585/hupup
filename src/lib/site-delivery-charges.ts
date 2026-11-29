import { DELIVERY_CHARGES } from "@/lib/site-copy";
import { FLAT_DEFAULTS } from "@/lib/delivery-flat";

/**
 * The website's delivery charges list (phone work board, website item 4, Nov 29, 2026): Abraham's approved sentences
 * (src/lib/site-copy.ts) with the amounts from Admin > Delivery settings, so a price changed there changes the site
 * too. With today's prices the words are exactly the approved ones. The extra-boat part shows only while that charge
 * is on in Admin. No other words are added.
 */
export function deliveryChargesFor(s: Record<string, unknown>): { title: string; lines: string[] } {
  const c = (k: keyof typeof FLAT_DEFAULTS) => {
    const n = Math.round(Number(s[k] ?? FLAT_DEFAULTS[k]));
    return Number.isFinite(n) && n >= 0 ? n : Math.round(Number(FLAT_DEFAULTS[k]));
  };
  const dollars = (cents: number) => "$" + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
  const extraBoatOn = (s.deliveryExtraBoatOn ?? FLAT_DEFAULTS.deliveryExtraBoatOn) !== false;
  const boats = extraBoatOn ? ", plus " + dollars(c("deliveryExtraBoatCents")) + " for each extra boat" : "";
  return {
    title: DELIVERY_CHARGES.title,
    lines: [
      "Bounce houses: " + dollars(c("deliveryBounceKjCents")) + " in Kiryas Joel, " + dollars(c("deliveryBounceOutCents")) + " outside Kiryas Joel.",
      "Laser tag: " + dollars(c("deliveryLaserKjCents")) + " in Kiryas Joel, " + dollars(c("deliveryLaserOutCents")) + " outside Kiryas Joel.",
      "Paddle boats: " + dollars(c("deliveryPaddleKjCents")) + " in Kiryas Joel, " + dollars(c("deliveryPaddleOutCents")) + " outside" + boats + ".",
      DELIVERY_CHARGES.lines[3],
      DELIVERY_CHARGES.lines[4],
    ],
  };
}
