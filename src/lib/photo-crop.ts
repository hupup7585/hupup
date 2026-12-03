/**
 * Coverage A220 (photo crop), Complete Rental System Appendix A. Built behind a choice by Abraham's rule (Dec 3, 2026,
 * 1:39 PM): "catalogPhotoCrop", "off" = today (photos kept in their own shape). Otherwise a catalog photo (item or
 * category) is cut to that shape from its middle in the Owner's own browser before it is uploaded, so every card
 * lines up. Free: no outside service. Client-safe.
 */
export const CROP_SHAPES = ["off", "4:3", "1:1", "16:9"] as const;
export type CropShape = (typeof CROP_SHAPES)[number];
export const cropShape = (v: unknown): CropShape => ((CROP_SHAPES as readonly string[]).includes(String(v)) ? (String(v) as CropShape) : "off");

/** The middle part of a w x h picture in that shape: [x, y, width, height]; null = no crop. */
export function cropBox(w: number, h: number, shape: CropShape): [number, number, number, number] | null {
  if (shape === "off" || !(w > 0 && h > 0)) return null;
  const [a, b] = shape.split(":").map(Number);
  const want = a / b;
  if (Math.abs(w / h - want) < 0.005) return null;
  if (w / h > want) {
    const cw = Math.round(h * want);
    return [Math.floor((w - cw) / 2), 0, cw, h];
  }
  const ch = Math.round(w / want);
  return [0, Math.floor((h - ch) / 2), w, ch];
}
