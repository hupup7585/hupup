import { promises as dnsP } from "node:dns";

/**
 * O46 (Phase 1; Website-First p9 "email authentication"; Complete Rental System p14 "SPF, DKIM and DMARC"): a free
 * check of the email domain's DNS, shown in System Status (setting "emailDnsCheckOn", off = today). Reads public DNS
 * only; changes nothing. DKIM is checked at Resend's usual name (resend._domainkey).
 */
export type DnsCheck = { name: "SPF" | "DKIM" | "DMARC"; ok: boolean; detail: string };
type Resolver = (host: string) => Promise<string[][]>;

export function emailDomain(from = process.env.EMAIL_FROM ?? ""): string {
  const m = from.match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
  return (m?.[1] ?? "hupupattractions.com").toLowerCase();
}

async function txt(resolve: Resolver, host: string): Promise<string[]> {
  try {
    return (await resolve(host)).map((parts) => parts.join(""));
  } catch {
    return [];
  }
}

export async function checkEmailDns(domain = emailDomain(), resolve: Resolver = (h) => dnsP.resolveTxt(h)): Promise<DnsCheck[]> {
  const [root, dmarc, dkim] = await Promise.all([txt(resolve, domain), txt(resolve, `_dmarc.${domain}`), txt(resolve, `resend._domainkey.${domain}`)]);
  const spf = root.filter((r) => /^v=spf1\b/i.test(r));
  const dm = dmarc.find((r) => /^v=DMARC1\b/i.test(r));
  const policy = dm?.match(/\bp=(none|quarantine|reject)\b/i)?.[1]?.toLowerCase();
  return [
    { name: "SPF", ok: spf.length === 1, detail: spf.length === 0 ? "No SPF record: some inboxes may treat our emails as spam." : spf.length > 1 ? "More than one SPF record: only one is allowed." : spf[0].includes("amazonses.com") || spf[0].includes("resend") ? "Set, and includes the email sender." : "Set, but it may not include the email sender (Resend)." },
    { name: "DKIM", ok: dkim.some((r) => /p=/.test(r)), detail: dkim.some((r) => /p=/.test(r)) ? "Set (Resend's signing key)." : "Not found at resend._domainkey: emails may not be signed." },
    { name: "DMARC", ok: Boolean(dm), detail: !dm ? "No DMARC record." : `Set (policy: ${policy ?? "not stated"}).` },
  ];
}
