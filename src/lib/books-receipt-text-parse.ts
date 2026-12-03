/** Books Spec P2-47: the receipt text reader (pure; also runs in the browser). See books-receipt-text.ts. */
export type ReceiptSuggestion = { vendor: string | null; date: string | null; totalCents: number | null; taxCents: number | null };

const MONEY = /\$?\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d{2})|-?\d+\.\d{2})\b/g;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const amounts = (line: string) => [...line.matchAll(MONEY)].map((m) => Math.round(Number(m[1].replace(/,/g, "")) * 100));
const pad = (n: number) => String(n).padStart(2, "0");

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const t = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso && y >= 2000 && y <= 2100 ? iso : null;
}

export function findDate(text: string): string | null {
  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) {
    const v = validDate(+m[1], +m[2], +m[3]);
    if (v) return v;
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/g)) {
    const v = validDate(+m[3], +m[1], +m[2]); // United States order: month first
    if (v) return v;
  }
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi)) {
    const v = validDate(+m[3], MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1, +m[2]);
    if (v) return v;
  }
  return null;
}

export function parseReceiptText(text: string): ReceiptSuggestion {
  const lines = String(text ?? "").slice(0, 20000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let totalCents: number | null = null;
  let taxCents: number | null = null;
  // the total: the last "total", "amount due" or "balance due" line that is not a subtotal; else the largest amount
  for (const l of lines) {
    const a = amounts(l);
    if (!a.length) continue;
    if (/\b(grand\s+total|total|amount\s+due|balance\s+due|amount\s+paid)\b/i.test(l) && !/sub\s*-?\s*total|total\s+(savings|items|tax)|tax\s+total/i.test(l)) totalCents = a[a.length - 1];
    if (/\b(sales\s+)?tax\b/i.test(l) && !/pre-?tax|tax\s*exempt|before\s+tax|tax\s+id/i.test(l)) taxCents = a[a.length - 1];
  }
  if (totalCents === null) {
    const all = lines.flatMap(amounts).filter((c) => c > 0);
    totalCents = all.length ? Math.max(...all) : null;
  }
  if (taxCents !== null && totalCents !== null && (taxCents < 0 || taxCents >= totalCents)) taxCents = null;
  // the store: the first line with words that is not a date, an address number line, a phone or a heading word
  const vendorLine = lines.find((l) => /[A-Za-z]{3,}/.test(l) && !/^(receipt|invoice|order|sale|customer copy|thank you)\b/i.test(l) && !/^\d/.test(l) && !/\(\d{3}\)|\d{3}[-.]\d{3}[-.]\d{4}|@|www\.|https?:/i.test(l) && !amounts(l).length);
  // never keep anything that looks like a card number
  const vendor = vendorLine && !/\d{12,19}/.test(vendorLine.replace(/[\s-]/g, "")) ? vendorLine.slice(0, 60) : null;
  return { vendor, date: findDate(lines.join("\n")), totalCents, taxCents };
}
