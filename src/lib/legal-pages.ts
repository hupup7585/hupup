/**
 * The legal pages in Admin (Abraham, Dec 2, 2026, website plan item 69: "Privacy, SMS Terms and Terms text: edit with
 * versions and an effective date; Terms on/off on the live site"). Each page has an optional text and an optional
 * effective date (customer words: the Owner's "I approve these exact words"; every published version is kept in the
 * history with Undo). Empty = today's text from the code, exactly (R5).
 *
 * The text is plain: a line starting with "## " is a heading; a blank line starts a new paragraph.
 *
 * Terms on the live site: "termsLiveOn" (off = today: /terms is preview only). Needs the other sections too (Payments:
 * the pay page's Terms box and the text it records; Admin: New booking's Terms question; Phone Line: the phone's Terms
 * step) to read the same switch and record the published text: until they do, they keep today's Terms setting.
 */
export const LEGAL_PAGES = {
  privacy: { textKey: "legalPrivacyText", dateKey: "legalPrivacyDate", title: "Privacy Policy", path: "/privacy" },
  terms: { textKey: "legalTermsText", dateKey: "legalTermsDate", title: "Terms and Conditions", path: "/terms" },
  smsTerms: { textKey: "legalSmsTermsText", dateKey: "legalSmsTermsDate", title: "SMS Terms", path: "/sms-terms" },
} as const;
export type LegalPageKey = keyof typeof LEGAL_PAGES;
export const LEGAL_TEXT_MAX = 40000;

export type LegalBlock = { heading: string } | { paragraph: string };

/**
 * What the text message terms page must keep (audit Dec 2, 2026): the texting approval (A2P registration) checks the
 * page for how to stop and get help, the message rates and how often messages come. Today's page has all of them.
 */
export const SMS_TERMS_MUST_KEEP: readonly { re: RegExp; words: string }[] = [
  { re: /\bSTOP\b/, words: "STOP (in capitals)" },
  { re: /\bHELP\b/, words: "HELP (in capitals)" },
  { re: /data rates/i, words: "message and data rates" },
  { re: /frequency/i, words: "message frequency" },
];

/** What the Privacy Policy must keep (audit Dec 2, 2026): the texting approval checks that text sign-up data is not shared. */
export const PRIVACY_MUST_KEEP: readonly { re: RegExp; words: string }[] = [
  { re: /will not be shared/i, words: "that text sign-up (opt-in) data and consent will not be shared" },
  { re: /third[- ]part/i, words: "with any third parties" },
];

/** The check for a page's text (null = fine; empty = today's text). */
export function checkLegalText(v: string, page?: LegalPageKey): string | null {
  const t = v.replace(/\r/g, "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs. Start a line with ## for a heading.";
  if (t.length > LEGAL_TEXT_MAX) return `Keep the page to ${LEGAL_TEXT_MAX} characters or fewer.`;
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  const must = page === "smsTerms" ? SMS_TERMS_MUST_KEEP : page === "privacy" ? PRIVACY_MUST_KEEP : null;
  if (must) {
    const missing = must.filter((m) => !m.re.test(t)).map((m) => m.words);
    if (missing.length) return `The texting approval needs this page to say: ${missing.join(", ")}. Please keep them in the text.`;
  }
  return null;
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";

/** The check for an effective date (null = fine; empty = today's date line). */
export function checkLegalDate(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (!new RegExp(`^(${MONTHS})( ([1-9]|[12]\\d|3[01]),)? 20\\d\\d$`).test(t)) return "Write the date like December 2, 2026 (or December 2026).";
  return null;
}

/** The page's own text as headings and paragraphs, or null when none is published (today's text shows). */
export function legalBlocks(v: unknown, page?: LegalPageKey): LegalBlock[] | null {
  if (typeof v !== "string" || !v.trim() || checkLegalText(v, page) !== null) return null;
  const out: LegalBlock[] = [];
  for (const chunk of v.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    let para: string[] = [];
    const flush = () => {
      if (para.length) out.push({ paragraph: para.join(" ") });
      para = [];
    };
    for (const l of lines) {
      if (l.startsWith("## ")) {
        flush();
        out.push({ heading: l.slice(3).trim() });
      } else para.push(l);
    }
    flush();
  }
  return out.length ? out : null;
}

/** The page's effective date line, or the fallback when none is published. */
export function legalDate(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() && checkLegalDate(v) === null ? v.trim() : fallback;
}

/** The Owner's text and date for a page (null text = today's text). */
export async function legalOverride(page: LegalPageKey): Promise<{ blocks: LegalBlock[] | null; date: string | null }> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as Record<string, unknown>;
    const d = s[LEGAL_PAGES[page].dateKey];
    return { blocks: legalBlocks(s[LEGAL_PAGES[page].textKey], page), date: typeof d === "string" && d.trim() && checkLegalDate(d) === null ? d.trim() : null };
  } catch {
    return { blocks: null, date: null };
  }
}

/**
 * Terms on the live site (website part): today's rule (on everywhere but the live site, or when the code's Terms have
 * an effective date) or the Owner's switch. Used by the website's /terms page, footer link and sitemap.
 */
export async function termsLiveNow(): Promise<boolean> {
  const { termsActive } = await import("@/lib/rental-terms");
  if (termsActive()) return true;
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = ((await getSettings()) as Record<string, unknown>).termsLiveOn;
    return v === true || v === "on" || v === "true";
  } catch {
    return false;
  }
}

/**
 * For the other sections (Payments, Admin, Phone Line) once they connect the switch: the Terms text a customer accepts
 * now and its version (the Owner's published text when there is one, else today's), so an acceptance records exactly
 * what was shown.
 */
export async function publishedTermsText(): Promise<{ text: string; version: string }> {
  const { TERMS_TEXT, TERMS_VERSION } = await import("@/lib/terms-content");
  const { getSettings } = await import("@/lib/settings");
  try {
    const s = (await getSettings()) as Record<string, unknown>;
    const v = s.legalTermsText;
    if (typeof v === "string" && v.trim() && checkLegalText(v, "terms") === null) {
      const { createHash } = await import("node:crypto");
      return { text: v.replace(/\r/g, "").trim(), version: `terms-owner-${createHash("sha256").update(v.trim()).digest("hex").slice(0, 12)}` };
    }
  } catch {
    /* today's text */
  }
  return { text: TERMS_TEXT, version: TERMS_VERSION };
}
