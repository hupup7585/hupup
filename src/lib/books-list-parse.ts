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
