/*
 * Phone idea #4, delivery area by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): after the key 7 hours,
 * "To check if we deliver to your zip code, press 1." The caller types the five digits and hears whether we deliver
 * there and the delivery charge, from Delivery settings (the town lists and prices, the free delivery promo by today's
 * date, and the Owner's ZIP rules when they are on). Admin "phoneZipCheck" ("off" = today, or "key7"); Admin
 * "phoneZipCheckFee" ("say" the charge, or "none": only yes or no); Admin "phoneZipCheckKjZips" (ZIP codes shared by
 * Kiryas Joel and its town, where both charges are said: 10950 to start). Every line is a draft.
 */
import { ORANGE_COUNTY_ZIPS } from "@/lib/orange-zips";
import { townQuote, zoneFee, type ZonePrices } from "@/lib/delivery-areas";

export const ZIP_CHECK_LINES = ["zipchk_offer", "zipchk_enter", "zipchk_yes", "zipchk_yes_fee", "zipchk_free", "zipchk_kj_shared", "zipchk_no", "zipchk_invalid"] as const;

export type ZipAnswer =
  | { kind: "invalid" }
  | { kind: "no"; zip: string }
  | { kind: "yes"; zip: string; town: string; feeCents: number }
  | { kind: "shared"; zip: string; town: string; kjCents: number; areaCents: number };

const zipList = (raw: unknown) => String(raw ?? "").split(/[\s,]+/).filter((z) => /^\d{5}$/.test(z));

export async function zipCheck(zip: string, s: Record<string, unknown>, now: Date = new Date()): Promise<ZipAnswer> {
  if (!/^\d{5}$/.test(zip)) return { kind: "invalid" };
  const town = ORANGE_COUNTY_ZIPS[zip];
  // the Owner's ZIP rules (New plan WF-30) first, when on: the rule's own price
  const R = await import("@/lib/delivery-rules");
  if (R.deliveryRulesOn(s)) {
    const rule = R.parseDeliveryRules(s.deliveryRules).find((r) => r.type === "zip" && r.match === zip);
    if (rule) return { kind: "yes", zip, town: town ?? `zip code ${zip}`, feeCents: rule.cents };
    if (R.deliveryRulesOnly(s)) return { kind: "no", zip };
  }
  if (!town) return { kind: "no", zip }; // Orange County, NY only
  const zp = s as ZonePrices;
  if (zipList(s.phoneZipCheckKjZips ?? "10950").includes(zip)) return { kind: "shared", zip, town, kjCents: zoneFee("local", zp, now), areaCents: zoneFee("area", zp, now) };
  const q = townQuote(`${town} NY ${zip}`, s as never, now);
  if (q?.ok) return { kind: "yes", zip, town, feeCents: q.feeCents };
  return { kind: "yes", zip, town, feeCents: zoneFee("outside", zp, now) }; // the rest of Orange County
}

/** "10 dollars", "12 dollars and 50 cents". */
export const dollarWords = (cents: number) => {
  const d = Math.floor(cents / 100), c = cents % 100;
  return `${d} dollar${d === 1 ? "" : "s"}${c ? ` and ${c} cent${c === 1 ? "" : "s"}` : ""}`;
};
/** "1 0 9 5 0": a ZIP code said digit by digit. */
export const zipWords = (zip: string) => zip.split("").join(" ");

/** The line and its values for an answer. */
export function zipAnswerLine(a: ZipAnswer, s: Record<string, unknown>): [string, Record<string, string>] {
  const fee = String(s.phoneZipCheckFee ?? "say") !== "none";
  if (a.kind === "invalid") return ["zipchk_invalid", {}];
  if (a.kind === "no") return ["zipchk_no", { zip: zipWords(a.zip) }];
  if (a.kind === "shared") return fee ? ["zipchk_kj_shared", { zip: zipWords(a.zip), town: a.town, kj: dollarWords(a.kjCents), area: dollarWords(a.areaCents) }] : ["zipchk_yes", { town: a.town }];
  if (!fee) return ["zipchk_yes", { town: a.town }];
  return a.feeCents === 0 ? ["zipchk_free", { town: a.town }] : ["zipchk_yes_fee", { town: a.town, fee: dollarWords(a.feeCents) }];
}
