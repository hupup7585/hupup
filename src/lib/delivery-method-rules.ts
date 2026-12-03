/** Main proof CR-B59: the deliveryMethodRules setting, read and checked (no database; safe for the settings list). See delivery-methods.ts. */
export const DELIVERY_METHODS = ["delivery", "pickup", "staffed"] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];
export type MethodRule = { method: DeliveryMethod; feeCents: number; items: number[] | null };

const LINE = /^(pickup|staffed)\s*:\s*\$\s*(\d{1,5}(?:\.\d{1,2})?)(?:\s+items\s+([\d,\s]+))?$/i;

export function parseMethodRules(raw: unknown): { rules: MethodRule[]; problem: string | null } {
  const rules: MethodRule[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of lines.entries()) {
    const m = LINE.exec(l);
    if (!m) return { rules, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write pickup or staffed, a colon and the fee, for example pickup: $0 or staffed: $75 items 12, 13.` };
    const method = m[1].toLowerCase() as DeliveryMethod;
    if (rules.some((r) => r.method === method)) return { rules, problem: `Line ${i + 1}: ${method} is listed twice.` };
    const items = m[3] ? m[3].split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
    rules.push({ method, feeCents: Math.round(Number(m[2]) * 100), items: items && items.length ? items : null });
  }
  return { rules, problem: null };
}
export const methodRulesRule = (v: string): string | null => parseMethodRules(v).problem;

