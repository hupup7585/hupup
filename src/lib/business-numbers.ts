/**
 * Item 65 (new plan, Abraham, Dec 2, 2026): the business's phone numbers, each from a field in Admin, and a list of
 * shared numbers the Owner can add to and remove from. Blank = today's number.
 *  - infoAlertPhone: where info@ email alerts are texted, and the only number whose "MORE" text gets an email back.
 *    Used now (src/lib/inbox.ts).
 *  - callbackCallerId: the number customers see when called back from the voicemail menu. The phone reads it once
 *    Claude connects it (CALLBACK_ID_CONNECTED); the call-back itself is off until Abraham approves it.
 *  - hotline: the number printed on the website, texts and emails. Kept here; changing where customers see it waits
 *    for Abraham's OK on the wording (HOTLINE_CONNECTED).
 *  - sharedNumbers: other numbers staff share (label and number), for the Owner's own list.
 */
export const BUSINESS_NUMBER_DEFAULTS = { hotline: "+18457777585", infoAlertPhone: "+18457777585", callbackCallerId: "+18457777585" } as const;
export const CALLBACK_ID_CONNECTED = false;
export const HOTLINE_CONNECTED = false;
export type SharedNumber = { label: string; number: string };
type St = Record<string, unknown> | null | undefined;

/** A US or Canada number in +1 form, from what the Owner typed ("(845) 777-7585", "845-777-7585", "+18457777585"). */
export function usNumber(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? `+1${ten}` : null;
}
export const prettyNumber = (e164: string) => e164.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

export function businessNumber(st: St, key: keyof typeof BUSINESS_NUMBER_DEFAULTS): string {
  const map = { hotline: "businessHotline", infoAlertPhone: "infoAlertPhone", callbackCallerId: "callbackCallerId" } as const;
  return usNumber(st?.[map[key]]) ?? BUSINESS_NUMBER_DEFAULTS[key];
}

export function parseSharedNumbers(raw: unknown): SharedNumber[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: SharedNumber[] = [];
  for (const r of v.slice(0, 50)) {
    const label = String((r as SharedNumber)?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const number = usNumber((r as SharedNumber)?.number);
    if (label && number) out.push({ label, number });
  }
  return out;
}

/** The info@ alert phone from Admin (today's number when blank or unreadable). */
export async function infoAlertPhone(): Promise<string> {
  try {
    const { getSettings } = await import("@/lib/settings");
    return businessNumber((await getSettings()) as unknown as Record<string, unknown>, "infoAlertPhone");
  } catch {
    return BUSINESS_NUMBER_DEFAULTS.infoAlertPhone;
  }
}
