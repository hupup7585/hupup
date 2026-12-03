import twilio from "twilio";
import { config } from "@/lib/config";

/**
 * Every URL Twilio might have signed for this request.
 * Twilio signs the exact public URL it called (e.g. https://hupup.vercel.app/api/voice/incoming),
 * which can differ from PUBLIC_BASE_URL (e.g. https://hupupattractions.com) while the domain is
 * being moved, so we accept either the configured base or the forwarded host.
 */
export function candidateUrls(req: Request): string[] {
  const u = new URL(req.url);
  const path = `${u.pathname}${u.search}`;
  const urls = new Set<string>([`${config.baseUrl()}${path}`]);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (host) {
    const proto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
    urls.add(`${proto}://${host.split(",")[0].trim()}${path}`);
  }
  return [...urls];
}

/** Parse a Twilio form POST and verify its X-Twilio-Signature. */
export async function readTwilioRequest(
  req: Request,
  authToken: string | undefined = process.env.TWILIO_AUTH_TOKEN,
): Promise<{ ok: boolean; body: Record<string, string>; query: URLSearchParams }> {
  const u = new URL(req.url);
  // Twilio always posts a form; anything else (a wrong Content-Type, a broken body) is not Twilio and is refused
  // cleanly instead of throwing (runtime error on /api/sms/status, Nov 27, 2026, relayed by Main on Dec 2)
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return { ok: false, body: {}, query: u.searchParams };
  }
  const body: Record<string, string> = {};
  form.forEach((v, k) => {
    body[k] = String(v);
  });
  const token = authToken;
  if (!token) {
    // Allowed only for local development / the simulate-call script. Deep check Dec 2 item 13 (M): never on a Vercel
    // server (preview or live), even when it is not built in production mode, so a missing token never opens the line
    return { ok: !config.isProd() && !process.env.VERCEL, body, query: u.searchParams };
  }
  const sig = req.headers.get("x-twilio-signature") || "";
  const ok = Boolean(sig) && candidateUrls(req).some((url) => twilio.validateRequest(token, sig, url, body));
  return { ok, body, query: u.searchParams };
}

export function twiml(xml: string, status = 200) {
  return new Response(xml, { status, headers: { "Content-Type": "text/xml; charset=utf-8" } });
}

export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response/>';
