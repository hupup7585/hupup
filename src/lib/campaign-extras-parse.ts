/**
 * Admin idea #8 (Dec 4, 2026), browser safe: saved promo templates and tag targeting for bulk texts.
 * campaignTemplates: one line per template, "Name | offer text" (written by the Owner; each campaign still waits for
 * Approve Wording before anything is sent). campaignTargets: JSON {"<campaign id>": ["tag", ...]}.
 */
export type CampaignTemplate = { name: string; body: string };

export function parseTemplates(raw: unknown): CampaignTemplate[] {
  if (typeof raw !== "string") return [];
  const out: CampaignTemplate[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const i = line.indexOf("|");
    if (i < 0) continue;
    const name = line.slice(0, i).trim().slice(0, 60);
    const body = line.slice(i + 1).replace(/\s+/g, " ").trim().slice(0, 600);
    if (name && body) out.push({ name, body });
    if (out.length >= 30) break;
  }
  return out;
}
export function templatesRule(raw: unknown): string | null {
  if (typeof raw !== "string") return "Write one template per line.";
  for (const line of raw.split(/\r?\n/)) if (line.trim() && !/^[^|]+\|\s*\S/.test(line)) return `This line needs "Name | offer text": ${line.trim().slice(0, 60)}`;
  return null;
}

export const normTag = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40);
export function parseTargets(raw: unknown): Record<string, string[]> {
  try {
    const j = typeof raw === "string" && raw.trim() ? JSON.parse(raw) : {};
    if (!j || typeof j !== "object" || Array.isArray(j)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(j)) if (/^\d+$/.test(k) && Array.isArray(v)) out[k] = [...new Set(v.map((x) => normTag(String(x))).filter(Boolean))].slice(0, 20);
    return out;
  } catch {
    return {};
  }
}
export const tagsFromText = (s: string) => [...new Set(s.split(",").map(normTag).filter(Boolean))].slice(0, 20);
