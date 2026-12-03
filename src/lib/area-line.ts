import { DELIVERY_FEE_SHORT } from "@/lib/site-copy";

/**
 * WB-39 (open question Q39, Dec 2, 2026): the line under the Service Area towns.
 *  - "kept" (today): "All in Orange County, NY. Delivery fee applies, call for pricing." (null here = today's line)
 *  - "removed": "Delivery fee applies, call for pricing."
 *  - "own": Abraham's own line (siteAreaLineOwn), once he writes it (empty = today's line)
 */
export function areaLineFor(s: Record<string, unknown>): string | null {
  const mode = String(s.siteAreaLineMode ?? "kept");
  if (mode === "removed") return DELIVERY_FEE_SHORT;
  if (mode === "own") {
    const t = String(s.siteAreaLineOwn ?? "").trim();
    return t && !checkAreaLine(t) ? t : null;
  }
  return null;
}

export function checkAreaLine(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (t.length > 160) return "Keep it to 160 characters or fewer.";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  return null;
}
