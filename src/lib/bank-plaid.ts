import { isoDate } from "@/lib/books";

/**
 * Q5 (built as far as it is free; Plaid costs money and waits for Abraham's yes): a bank feed. Books Options "Bank Feed":
 * empty (today) statement files only; "plaidFile": Upload a Statement also reads a Plaid transactions file (the JSON a
 * Plaid /transactions/get or /transactions/sync answer holds), through the same masking, duplicate check and matcher as
 * a CSV. No connection to Plaid is made here (no key, no network call). With Abraham's yes and a Plaid plan, the live
 * feed would hand its answer to this same reader. Plaid's amount is positive for money out, so it is turned around;
 * pending transactions are skipped; the transaction ID's last 10 characters go at the end of the description so two
 * identical real lines stay two and the same file again adds nothing.
 */
export const PLAID_COST = "Plaid: pay as you go per connected bank account each month, or a monthly plan (prices on request; check plaid.com/pricing).";

export function looksLikePlaid(name: string, text: string): boolean {
  if (!/\.json$/i.test(name) && !/^\s*\{/.test(text)) return false;
  return /"transactions"\s*:|"added"\s*:/.test(text);
}

type PlaidTx = { date?: string; authorized_date?: string; amount?: number; name?: string; merchant_name?: string; pending?: boolean; transaction_id?: string; iso_currency_code?: string | null };

export function parsePlaidJson(text: string): { lineDate: string; description: string; amountCents: number }[] {
  let j: { transactions?: PlaidTx[]; added?: PlaidTx[] };
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(j.transactions) ? j.transactions : Array.isArray(j.added) ? j.added : [];
  const out: { lineDate: string; description: string; amountCents: number }[] = [];
  for (const t of list.slice(0, 5000)) {
    if (t.pending) continue;
    if (t.iso_currency_code && t.iso_currency_code !== "USD") continue;
    const lineDate = isoDate(String(t.date ?? ""));
    const amt = Number(t.amount);
    if (!lineDate || !Number.isFinite(amt) || amt === 0) continue;
    const id = String(t.transaction_id ?? "").replace(/[^A-Za-z0-9]/g, "").slice(-10);
    const description = [String(t.merchant_name || t.name || "").replace(/\s+/g, " ").trim().slice(0, 120), id ? `(id ${id})` : ""].filter(Boolean).join(" ") || "Bank line";
    out.push({ lineDate, description, amountCents: -Math.round(amt * 100) });
  }
  return out;
}
