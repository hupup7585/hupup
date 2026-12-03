/**
 * O8 (Phase 1; Complete Rental System p15 "IP restrictions for Admin"): a list of internet addresses the Secretary may
 * use Admin from (drivers on mobile data are never limited) (setting "adminIpAllowList", one per line; blank = anywhere, as today). The Owner is never blocked, so
 * nobody can be locked out of fixing it; IP_LIST_OFF=1 in Vercel also turns it off at once. Addresses can be exact
 * (203.0.113.7) or a whole network written with a star at the end (203.0.113.*).
 */
export function parseIpList(v: unknown): string[] {
  return String(v ?? "")
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function checkIpList(v: string): string | null {
  // audit Dec 3, 2026: each part 0 to 255, and an IPv6 address must have its colons ("face" is not an address)
  const v4 = (x: string) => /^(\d{1,3}\.){1,3}(\d{1,3}|\*)$/.test(x) && x.split(".").every((p) => p === "*" || Number(p) <= 255) && (x.endsWith("*") || x.split(".").length === 4);
  const v6 = (x: string) => /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}\*?$/i.test(x) || /^[0-9a-f]{1,4}(:[0-9a-f]{0,4})+:\*$/i.test(x);
  for (const x of parseIpList(v)) if (!v4(x) && !v6(x)) return `"${x}" is not an internet address (like 203.0.113.7 or 203.0.113.*).`;
  return null;
}

export function ipAllowed(ip: string | null, list: string[]): boolean {
  if (!list.length) return true;
  if (!ip) return false;
  return list.some((x) => (x.endsWith("*") ? ip.startsWith(x.slice(0, -1)) : ip === x));
}

export function requestIp(h: Headers): string | null {
  return h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** May this signed-in person use Admin from here? The Owner and drivers always may. */
export async function staffIpOk(role: string, env: Record<string, string | undefined> = { IP_LIST_OFF: process.env.IP_LIST_OFF }): Promise<boolean> {
  // office staff only: drivers work from phones on mobile data, whose address changes all the time
  if (role !== "secretary" || env.IP_LIST_OFF === "1") return true;
  const { getSettings } = await import("@/lib/settings");
  const list = parseIpList(((await getSettings()) as unknown as Record<string, unknown>).adminIpAllowList);
  if (!list.length) return true;
  const { headers } = await import("next/headers");
  return ipAllowed(requestIp(await headers()), list);
}
