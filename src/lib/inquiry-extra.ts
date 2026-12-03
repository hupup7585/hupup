/**
 * New plan, document difference 5 (Customer App p2: more inquiry fields) and the party planner form (D1 #711-733),
 * built as a switch (Abraham, Dec 3, 2026, 1:39 PM). Off by default ("siteInquiryExtraOn"): today's short form (WF p4).
 * On: the contact form also asks for the on-site contact, how many of the rental, delivery preference, the surface,
 * power, access, the guest count, and one acknowledgment box that must be ticked ("a request, not a booking").
 * The answers are added to the inquiry's message as an "Extra details" block (no new database column), so staff see
 * them in Website Inquiries. The labels are new customer words: DRAFT until Abraham approves them
 * ("siteInquiryExtraWords"); without them the extra fields never show on the live site. Client-safe (no server imports).
 */
export type ExtraWords = {
  onSite: string;
  quantity: string;
  delivery: string;
  deliveryDrop: string;
  deliveryAsk: string;
  surface: string;
  surfaceGrass: string;
  surfaceHard: string;
  surfaceIndoor: string;
  surfaceOther: string;
  power: string;
  powerYes: string;
  powerNo: string;
  powerUnsure: string;
  access: string;
  guests: string;
  ack: string;
  ackNeeded: string;
};
export const DRAFT_EXTRA_WORDS: ExtraWords = {
  onSite: "On-site contact name and phone (optional)",
  quantity: "How many of this rental? (optional)",
  delivery: "Delivery",
  deliveryDrop: "Please deliver and pick up",
  deliveryAsk: "Not sure yet",
  surface: "Where will it go?",
  surfaceGrass: "Grass",
  surfaceHard: "Concrete or blacktop",
  surfaceIndoor: "Indoors",
  surfaceOther: "Not sure or other",
  power: "Is there an outlet within 50 feet?",
  powerYes: "Yes",
  powerNo: "No",
  powerUnsure: "Not sure",
  access: "Anything about getting there: stairs, gates, narrow paths (optional)",
  guests: "About how many guests? (optional)",
  ack: "I understand this is a request, not a booking. The team will call me to confirm.",
  ackNeeded: "Please tick the box to show you understand this is a request, not a booking.",
};
export const EXTRA_WORD_NAMES = Object.keys(DRAFT_EXTRA_WORDS) as (keyof ExtraWords)[];

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseExtraWords(text: unknown): Partial<ExtraWords> {
  const out: Partial<ExtraWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (EXTRA_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof ExtraWords] = m[2];
  }
  return out;
}
export function checkExtraWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(EXTRA_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${EXTRA_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 300) return `"${m[1]}": 1 to 300 characters.`;
  }
  return null;
}

/** The extra fields' words while they may show: null = Off, or (live site) not every label is the Owner's. */
export function inquiryExtra(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): ExtraWords | null {
  if (!on(s.siteInquiryExtraOn)) return null;
  const own = parseExtraWords(s.siteInquiryExtraWords);
  if (env.VERCEL_ENV === "production" && EXTRA_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_EXTRA_WORDS, ...own };
}

const cut = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const num = (v: unknown) => {
  const n = Math.round(Number(String(v ?? "").trim()));
  return String(v ?? "").trim() && Number.isFinite(n) && n >= 1 && n <= 100000 ? String(n) : "";
};
const CHOICES: Record<string, Record<string, keyof ExtraWords>> = {
  delivery: { drop: "deliveryDrop", ask: "deliveryAsk" },
  surface: { grass: "surfaceGrass", hard: "surfaceHard", indoor: "surfaceIndoor", other: "surfaceOther" },
  power: { yes: "powerYes", no: "powerNo", unsure: "powerUnsure" },
};
export const EXTRA_CHOICES = CHOICES;

/** The "Extra details" block for the message (staff read it in Website Inquiries), or an error when the box is not ticked. */
export function extraDetails(get: (k: string) => string | null, w: ExtraWords): { ok: true; text: string } | { ok: false; error: string; field: string } {
  if (get("xAck") !== "on") return { ok: false, error: w.ackNeeded, field: "xAck" };
  const lines: string[] = [];
  const add = (label: string, v: string) => v && lines.push(`${label.replace(/\s*\(optional\)\s*$/i, "")}: ${v}`);
  add(w.onSite, cut(get("xOnSite"), 120));
  add(w.quantity, num(get("xQuantity")));
  for (const k of Object.keys(CHOICES)) {
    const pick = CHOICES[k][String(get(`x${k[0].toUpperCase()}${k.slice(1)}`) ?? "")];
    add(w[k as keyof ExtraWords], pick ? w[pick] : "");
  }
  add(w.access, cut(get("xAccess"), 300));
  add(w.guests, num(get("xGuests")));
  lines.push(`${w.ack}: yes`);
  return { ok: true, text: `Extra details:\n${lines.join("\n")}` };
}
