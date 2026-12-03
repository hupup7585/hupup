/**
 * New plan WF-5-13..16 and WF-12-2 (Dec 3, 2026), migration 0160: equipment details on each Catalog item (for example a
 * bounce house's capacity, blower and anchoring; a maze's modules and footprint). The Owner keeps the field names per
 * category in equipmentDetailFields, one category a line: "Category name: Field, Field". A line whose name is part of the
 * category's name counts for it (e.g. "Laser" for "Laser Tag"). Staff only: shown in Catalog and on the driver's stop,
 * never on the website, phone or customer messages. Behind equipmentDetailsOn (default Off). Client-safe (no database).
 */
export const equipmentDetailsOn = (s: Record<string, unknown>) => s.equipmentDetailsOn === true;
export const MAX_DETAIL = 120;

export function parseDetailFields(raw: unknown): { match: string; fields: string[] }[] {
  return String(raw ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => /^\s*([^:]{1,60}):(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ match: m[1].trim(), fields: [...new Set(m[2].split(",").map((f) => f.replace(/\s+/g, " ").trim()).filter((f) => f && f.length <= 40 && !/[<>]/.test(f)))] }))
    .filter((x) => x.match && x.fields.length);
}

export function detailFieldsRule(v: string): string | null {
  for (const l of v.replace(/\r/g, "").split("\n")) {
    if (!l.trim()) continue;
    if (!/^\s*[^:]{1,60}:\s*\S/.test(l)) return 'One category a line, like "Jumping balloons: Capacity, Blower, Anchoring".';
    if (/[<>]/.test(l)) return "Plain words only (no < or >).";
  }
  return null;
}

/** The field names for an item in this category (first matching line; none = no details box). */
export function fieldsFor(categoryName: string, raw: unknown): string[] {
  const name = categoryName.toLowerCase();
  return parseDetailFields(raw).find((x) => name.includes(x.match.toLowerCase()))?.fields ?? [];
}

/** The details typed on the Edit form (fields named "detail:<Field>"), only the category's fields, trimmed. */
export function detailsFromForm(fd: FormData, fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = String(fd.get(`detail:${f}`) ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_DETAIL);
    if (v) out[f] = v;
  }
  return out;
}

/** "Capacity: 8 · Blower: 1.5 HP" in the category's field order ("" = nothing filled). */
export function detailsLine(details: unknown, fields: string[]): string {
  const d = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  return fields.filter((f) => typeof d[f] === "string" && d[f]).map((f) => `${f}: ${d[f]}`).join(" · ");
}
