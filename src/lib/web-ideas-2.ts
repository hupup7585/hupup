/**
 * Abraham's ideas list, Website #14, #18, #19 and #20 (Dec 4, 2026, 11:05 AM: "all options possible ... but turn off").
 * Each has its own switch, Off by default (today: none of this shows). New customer words are DRAFT: previews show the
 * draft; the live site shows a feature only with the Owner's own words.
 * #14 siteZoneMapOn: /delivery-area: the Owner's Google map of the delivery area (embedded, free, no key) and, with
 *     siteZoneFeesOn, his list of towns and delivery fees (siteZoneTownFees, "Town | fee"). Middletown is never shown.
 * #18 siteGoogleMapOn: a map of the business from Google (keyless embed, free) on the home page; siteGoogleProfileUrl
 *     adds a link to the Google Business profile (reviews and hours there).
 * #19 siteHolyBannerOn: an automatic banner before and during each Shabbos and Yom Tov, from the same times the
 *     phone and bookings use (candle lighting and reopening), siteHolyBannerDays (1) days ahead. The Owner's closed days
 *     stay in Closures (already built). Earlier decision: the phone handles holidays; this is an extra, Off.
 * #20 siteInvoicePdfOn: a "Download as PDF" button on the customer's invoice page (the signed link only); the PDF is made
 *     from the same words as the printed page. Receipts after paying already have one (paidReceiptPdfOn, Payments).
 */
type St = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const on = (v: unknown) => v === true || v === "true" || v === "on";
const live = (env: Env) => env.VERCEL_ENV === "production";
const noMiddletown = (t: string) => !/middletown/i.test(t);

function lines<T extends Record<string, string>>(own: unknown, draft: T, env: Env): T | null {
  const names = Object.keys(draft);
  const o: Record<string, string> = {};
  for (const line of String(own ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && names.includes(m[1])) o[m[1]] = m[2];
  }
  if (live(env) && names.some((k) => !o[k])) return null;
  return { ...draft, ...o } as T;
}
export function checkLines(text: string, names: string[]): string | null {
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !names.includes(m[1])) return `Write one "name: words" per line. Names: ${names.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 240 || /[<>]/.test(m[2])) return `"${m[1]}": plain words, 1 to 240 characters.`;
    if (/middletown/i.test(m[2])) return "Middletown is never shown on the website.";
  }
  return null;
}

/* ---------- #14 delivery area ---------- */
export const DRAFT_ZONE_WORDS = { heading: "Delivery Area", intro: "We deliver across Orange County, NY. Find your town below, or call us to check your address.", town: "Town", fee: "Delivery Fee", map: "Delivery Area Map" };
export const checkZoneWords = (v: string) => checkLines(v, Object.keys(DRAFT_ZONE_WORDS));
export const zoneWords = (s: St, env: Env = process.env) => (on(s.siteZoneMapOn) ? lines(s.siteZoneWords, DRAFT_ZONE_WORDS, env) : null);
/** The Google My Maps page made embeddable (".../maps/d/viewer?mid=X" or ".../maps/d/edit?mid=X" -> ".../maps/d/embed?mid=X"). */
export function zoneEmbedUrl(mapUrl: unknown): string | null {
  const m = /^https:\/\/(?:www\.)?google\.com\/maps\/d\/(?:u\/\d+\/)?(?:viewer|edit|embed)\?(?:[^#]*&)?mid=([\w-]{10,80})/.exec(String(mapUrl ?? "").trim());
  return m ? `https://www.google.com/maps/d/embed?mid=${m[1]}` : null;
}
export function parseTownFees(v: unknown): { town: string; fee: string }[] {
  const out: { town: string; fee: string }[] = [];
  for (const line of String(v ?? "").replace(/\r/g, "").split("\n")) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length === 2 && p[0] && p[1] && noMiddletown(p[0])) out.push({ town: p[0].slice(0, 60), fee: p[1].slice(0, 40) });
  }
  return out.slice(0, 80);
}
export function checkTownFees(v: string): string | null {
  for (const line of v.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const p = line.split("|").map((x) => x.trim());
    if (p.length !== 2 || !p[0] || !p[1] || /[<>]/.test(line)) return `Write one town a line: Town | fee (for example: Monroe | $15). This line is not right: "${line.trim().slice(0, 60)}"`;
    if (/middletown/i.test(p[0])) return "Middletown is never shown on the website.";
  }
  return null;
}
export const townFees = (s: St) => (on(s.siteZoneMapOn) && on(s.siteZoneFeesOn) ? parseTownFees(s.siteZoneTownFees) : []);

/* ---------- #18 Google map and profile ---------- */
export const DRAFT_GOOGLE_WORDS = { heading: "Find Us", profile: "See Us on Google" };
export const checkGoogleWords = (v: string) => checkLines(v, Object.keys(DRAFT_GOOGLE_WORDS));
export const googleWords = (s: St, env: Env = process.env) => (on(s.siteGoogleMapOn) ? lines(s.siteGoogleWords, DRAFT_GOOGLE_WORDS, env) : null);
/** A keyless Google map of the place the Owner names (the business name and town, as Google lists it). */
export function googleEmbedUrl(place: unknown): string | null {
  const q = String(place ?? "").trim();
  if (!q || q.length > 150 || /[<>]/.test(q) || !noMiddletown(q)) return null;
  return `https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed`;
}
export function profileUrl(v: unknown): string | null {
  const u = String(v ?? "").trim();
  return /^https:\/\/(www\.)?(google\.com\/maps|maps\.app\.goo\.gl|g\.page|share\.google|maps\.google\.com|business\.google\.com)\/[^\s"'<>]*$/.test(u) || /^https:\/\/g\.co\/kgs\/[\w-]+$/.test(u) ? u : null;
}
export const checkProfileUrl = (v: string) => (!v.trim() || profileUrl(v) ? null : "Paste the link of your Google Business profile (it starts with https://maps.app.goo.gl/, https://g.page/ or https://www.google.com/maps/).");

/* ---------- #19 Shabbos and Yom Tov banner ---------- */
export const DRAFT_HOLY_BANNER = "We are closed for {name} from {closes} until {opens}. You can leave a message, and we will call you back after {name}.";
export function checkHolyBanner(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (t.length > 300 || /[<>]/.test(t)) return "Plain words, up to 300 characters.";
  if (/\{(?!name\}|closes\}|opens\})[^}]*\}/.test(t)) return "Only {name}, {closes} and {opens} can be filled in.";
  if (/shabbes|shabbat/i.test(t)) return 'Written text says "Shabbos".';
  return null;
}
const when = (d: Date) => `${d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long" })} at ${d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`;
/** The banner now, or null (Off; not within the days before; no words on the live site). */
export async function holyBanner(s: St, now = new Date(), env: Env = process.env): Promise<string | null> {
  if (!on(s.siteHolyBannerOn)) return null;
  const words = String(s.siteHolyBannerWords ?? "").trim() || (live(env) ? "" : DRAFT_HOLY_BANNER);
  if (!words || checkHolyBanner(words)) return null;
  const days = ["0", "1", "2", "3"].includes(String(s.siteHolyBannerDays)) ? Number(s.siteHolyBannerDays) : 1;
  const { holyRuns } = await import("@/lib/holy-times");
  const J = await import("@/lib/jewish-calendar");
  const today = J.localISO(now);
  const run = holyRuns(J.addDaysISO(today, -3), 2, s as never).find((r) => r.reopens && now < r.reopens && J.addDaysISO(r.erev, -days) <= today);
  if (!run || !run.candles || !run.reopens) return null;
  const onlyShabbos = run.days.every((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 6);
  const name = onlyShabbos ? "Shabbos" : run.names.map((n) => n.replace(/Shabbat|Shabbes/gi, "Shabbos")).join(" and ") || "Yom Tov";
  return words.replace(/\{name\}/g, name).replace(/\{closes\}/g, when(run.cutoff ?? run.candles)).replace(/\{opens\}/g, when(run.reopens));
}

/* ---------- #20 invoice PDF ---------- */
export const DRAFT_INVOICE_PDF_LABEL = "Download as PDF";
export const invoicePdfLabel = (s: St, env: Env = process.env) => {
  if (!on(s.siteInvoicePdfOn)) return null;
  const own = String(s.siteInvoicePdfLabel ?? "").trim();
  return own || (live(env) ? null : DRAFT_INVOICE_PDF_LABEL);
};
