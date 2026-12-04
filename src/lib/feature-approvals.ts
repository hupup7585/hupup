/**
 * New plan WF-12-5 / WF-12-7 (Website-First p.8, Dec 3, 2026): the feature list shows each feature's stage (Off, Beta,
 * On), what it depends on, whether it costs money and the date the Owner approved it. A feature that costs money is
 * never turned on because it was built: with the Owner's switch paidNeedsApprovalOn (default Off = as today, where the
 * code-and-typed-words safety check already guards these), turning one on also needs its approval date in the list.
 * The Owner writes one line per switch: googleLiveVoice = 2026-12-10
 */
export const PAID_SWITCHES: Record<string, string> = {
  googleLiveVoice: "The paid Google voice",
  makeRecordingOn: "Make Recording with the paid Google voice",
  callRecording: "Call recording (the phone company charges for recording minutes)",
  solaPhonePayOn: "Card payments on the phone (card fees per payment)",
  stripeProvider: "Stripe as the phone card provider (card fees per payment)",
  routeGoogleTimesOn: "Route Planner: Check Drive Time With Google (Google Routes, about $0.005 per check)",
  studioPhoneRecordOn: "Recording Studio: record a slot by phone (Twilio minutes, about $0.0085 a minute to call in plus $0.0025 a minute to record)",
};

const realDate = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso; };

/** The Owner's approval list: one "switch = date" a line. */
export function parseApprovals(raw: unknown): { dates: Map<string, string>; problem: string | null } {
  const dates = new Map<string, string>();
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of lines.entries()) {
    const m = /^([A-Za-z][A-Za-z0-9]{1,60})\s*=\s*(\d{4}-\d{2}-\d{2})$/.exec(l);
    if (!m) return { dates, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write the switch, then = and the date you approved it, for example googleLiveVoice = 2026-12-10.` };
    if (!Object.hasOwn(PAID_SWITCHES, m[1])) return { dates, problem: `Line ${i + 1}: ${m[1]} is not one of the switches that cost money (${Object.keys(PAID_SWITCHES).join(", ")}).` };
    if (!realDate(m[2])) return { dates, problem: `Line ${i + 1}: ${m[2]} is not a real date.` };
    dates.set(m[1], m[2]);
  }
  return { dates, problem: null };
}
export const checkApprovals = (v: string): string | null => parseApprovals(v).problem;

/** Turning a paid switch on while the Owner's rule is on: the reason it is refused, or null. Turning off is never blocked. */
export function paidApprovalRefusal(s: Record<string, unknown>, key: string, turningOn: boolean): string | null {
  if (!turningOn || s.paidNeedsApprovalOn !== true || !Object.hasOwn(PAID_SWITCHES, key)) return null;
  if (parseApprovals(s.featureApprovals).dates.has(key)) return null;
  return `${PAID_SWITCHES[key]} costs money. Write the date you approved it in Settings (Paid features: approval dates, ${key} = date) before turning it on.`;
}
