/* Admin idea #10: the season rule parser (browser-safe; rules and use in season-rules.ts). */
export const SEASON_CLOSED = 1_000_000;
export type SeasonRule = { target: { item: number } | { category: number }; from: string; to: string; yearly: boolean; line: string };

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function parseSeasonRules(raw: unknown): SeasonRule[] {
  const out: SeasonRule[] = [];
  for (const line0 of String(raw ?? "").split(/\r?\n/)) {
    const line = line0.trim();
    const m = line.match(/^(c:)?(\d+)\s*:\s*(\S+)\s+to\s+(\S+)$/i);
    if (!m) continue;
    const [, cat, id, from, to] = m;
    const yearly = MD.test(from) && MD.test(to);
    const once = ISO.test(from) && ISO.test(to) && from <= to;
    if (!yearly && !once) continue;
    out.push({ target: cat ? { category: Number(id) } : { item: Number(id) }, from, to, yearly, line });
  }
  return out;
}

/** The Admin check for the seasonRules box: null when every line is good, else the first bad line. */
export function seasonRulesRule(v: string): string | null {
  const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const good = parseSeasonRules(v).length;
  if (good === lines.length) return null;
  const bad = lines.find((l) => !parseSeasonRules(l).length);
  return `This line is not a season rule: "${bad}". Write "item ID: MM-DD to MM-DD" (every year), "c:category ID: MM-DD to MM-DD", or "item ID: YYYY-MM-DD to YYYY-MM-DD" (one time).`;
}

/** Whether a rule closes this date (a yearly range can cross the new year: 11-15 to 04-01). */
export function closedOn(rule: SeasonRule, iso: string): boolean {
  if (!rule.yearly) return iso >= rule.from && iso <= rule.to;
  const md = iso.slice(5);
  return rule.from <= rule.to ? md >= rule.from && md <= rule.to : md >= rule.from || md <= rule.to;
}

export function ruleCovers(rule: SeasonRule, productId: number, categoryId: number | null): boolean {
  return "item" in rule.target ? rule.target.item === productId : categoryId !== null && rule.target.category === categoryId;
}

