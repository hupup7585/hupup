/**
 * Books deep audit (Dec 3, 2026; new plan rule R1): a Books list the Owner edits in Books Options, one item per line.
 * Empty keeps today's list. Pure, so Books Options can check it as it is typed.
 */
export function parseLabelList(text: string, max = 20): { list: string[]; error: string | null } {
  const list: string[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const v = raw.trim().replace(/\s+/g, " ");
    if (!v) continue;
    if (v.length > 80) return { list: [], error: `"${v.slice(0, 30)}...": at most 80 letters a line.` };
    if (/\d{12,}/.test(v.replace(/[\s-]/g, ""))) return { list: [], error: "A line looks like a card or account number." };
    if (!list.some((x) => x.toLowerCase() === v.toLowerCase())) list.push(v);
  }
  if (list.length > max) return { list: [], error: `Up to ${max} lines.` };
  return { list, error: null };
}

/** A stable key for a line the Owner wrote (a ticked box is saved under it). */
export const labelKey = (label: string) => `x_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40)}`;

/** Books deep audit (Dec 3, 2026): keys for a list of the Owner's lines. labelKey keeps only the first 40 letters, so two
 * long lines that start the same got one key (one ticked both; a year-end step was dropped). A key already used gets
 * _2, _3 and so on; a line whose key is not shared keeps its key, so the ticks already saved stay. */
export function labelKeys(labels: string[], taken: Iterable<string> = []): string[] {
  const used = new Set(taken);
  return labels.map((l) => {
    const base = labelKey(l);
    let k = base;
    for (let n = 2; used.has(k); n++) k = `${base}_${n}`;
    used.add(k);
    return k;
  });
}

/** A number of days the Owner may set (rule R2): empty uses today's number. */
export function parseDays(v: string, min: number, max: number): { days: number | null; error: string | null } {
  const t = String(v ?? "").trim();
  if (!t) return { days: null, error: null };
  const n = Number(t);
  if (!Number.isInteger(n) || n < min || n > max) return { days: null, error: `Write a whole number of days from ${min} to ${max}, or leave it empty.` };
  return { days: n, error: null };
}

/** Books deep audit (Dec 3, 2026; rule R2): the Books Check's unusual expense rule, like "3 times, 100.00".
 * Empty: 3 times and 100.00 (today). */
export function parseUnusualExpense(v: string): { times: number; minCents: number; error: string | null } {
  const t = String(v ?? "").trim();
  if (!t) return { times: 3, minCents: 10000, error: null };
  const m = /^(\d{1,2}(?:\.\d)?)\s*times?\s*,\s*\$?(\d{1,7}(?:\.\d{1,2})?)$/i.exec(t);
  const times = m ? Number(m[1]) : NaN;
  if (!m || !(times >= 1.5 && times <= 20)) return { times: 3, minCents: 10000, error: "Write it like 3 times, 100.00 (1.5 to 20 times), or leave it empty." };
  return { times, minCents: Math.round(Number(m[2]) * 100), error: null };
}
