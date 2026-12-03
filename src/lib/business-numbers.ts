/**
 * Item 65 (new plan, Abraham, Dec 2, 2026): the business's phone numbers, each from a field in Admin, and a list of
 * shared numbers the Owner can add to and remove from. Blank = today's number.
 *  - infoAlertPhone: the old info@ texts number. It moved to Owner Alerts (item 37, src/lib/owner-alert-routes.ts),
 *    and nothing reads this one now.
 *  - callbackCallerId: the number customers see when called back from the voicemail menu. Connected (deep check A-24,
 *    Dec 3, 2026): the phone uses it; a new number is saved only if it is one of the Twilio account's own numbers (a
 *    read-only check of the Twilio number list), so a call can always show it. Blank = (845) 777-7585, as before.
 *  - hotline: the number printed on the website, texts and emails. Kept here; changing where customers see it waits
 *    for Abraham's OK on the wording (HOTLINE_CONNECTED).
 *  - sharedNumbers: other numbers staff share (label and number), for the Owner's own list.
 */
export const BUSINESS_NUMBER_DEFAULTS = { hotline: "+18457777585", infoAlertPhone: "+18457777585", callbackCallerId: "+18457777585" } as const;
export const CALLBACK_ID_CONNECTED = true;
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


/**
 * Deep check A-24 (Dec 3, 2026): is this number one of the Twilio account's own numbers? A read-only look at the
 * account's number list (free). "unknown" when Twilio is not set up or does not answer.
 */
export async function twilioHasNumber(e164: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<"yes" | "no" | "unknown"> {
  const sid = env.TWILIO_ACCOUNT_SID;
  const tok = env.TWILIO_AUTH_TOKEN;
  if (!sid || !tok) return "unknown";
  try {
    const res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(e164)}`, {
      headers: { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString("base64")}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return "unknown";
    const j = (await res.json().catch(() => ({}))) as { incoming_phone_numbers?: { phone_number?: string }[] };
    return (j.incoming_phone_numbers ?? []).some((n) => n.phone_number === e164) ? "yes" : "no";
  } catch {
    return "unknown";
  }
}
