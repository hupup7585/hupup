/** Books Spec P5-6: "Category = amount" budget lines (no imports, so Books Options can check them). */
export function parseBudget(text: string): { lines: { category: string; cents: number }[]; error: string | null } {
  const lines: { category: string; cents: number }[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^(.{1,60}?)\s*=\s*\$?([\d,]{1,10}(?:\.\d{1,2})?)$/.exec(l);
    if (!m) return { lines: [], error: `Write each line as Category = amount (for example Fuel = 400.00): "${l.slice(0, 40)}".` };
    const category = m[1].trim();
    if (lines.some((x) => x.category.toLowerCase() === category.toLowerCase())) return { lines: [], error: `${category} is listed twice.` };
    lines.push({ category, cents: Math.round(Number(m[2].replace(/,/g, "")) * 100) });
  }
  return { lines, error: null };
}
