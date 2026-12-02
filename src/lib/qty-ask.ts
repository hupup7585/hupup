/**
 * New plan 9C item 22 (Abraham, Dec 2, 2026): ask the quantity on the phone, per category, with a highest quantity
 * (Phone settings). Off for every category by default (today: every item goes in as one). The question is a new line
 * (qty_ask) waiting for Abraham's words: until he approves it the live line never asks (preview asks, as a draft).
 * Setting phoneQtyAsk: JSON {"<category id>": highest 2 to 9}.
 */
export const QTY_MAX = 9;
export function parseQtyAsk(raw: unknown): Record<string, number> {
  let v: unknown;
  try {
    v = JSON.parse(String(raw ?? "").trim() || "{}");
  } catch {
    v = {};
  }
  const out: Record<string, number> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
      const m = Number(n);
      if (/^\d+$/.test(k) && Number.isInteger(m) && m >= 2 && m <= QTY_MAX) out[k] = m;
    }
  }
  return out;
}
/** The highest quantity asked for this category; 0 = not asked (one item). */
export const qtyMax = (settings: Record<string, unknown> | undefined, categoryId: number) => parseQtyAsk(settings?.phoneQtyAsk)[String(categoryId)] ?? 0;
