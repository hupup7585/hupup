/**
 * New plan, future phase (D1 #711-733: translation), a MONEY item built ready behind a switch (Abraham, Dec 3, 2026,
 * 1:39 PM: "keeping only money ... for your yes"). Off by default ("siteTranslateOn"); no Weglot account is opened.
 *
 * Cost (weglot.com/pricing, Dec 3, 2026, before tax): Free = 2,000 words and 1 language (our website is larger, so
 * Weglot would stop translating); Starter $17 a month (EUR 15) = 10,000 words, 1 language; Business EUR 29 a month =
 * 50,000 words. Needs Abraham's yes and his own Weglot account. The languages and translations are chosen in Weglot.
 *
 * On, with the Weglot project code (wg_ and 32 letters or digits) typed in Admin: the website loads Weglot's script and
 * its language button. Never on Admin pages or a customer's private links.
 */
export const WEGLOT_CODE = /^wg_[0-9a-f]{32}$/;
export const WEGLOT_COST = "Free up to 2,000 words and 1 language; Starter $17 a month (10,000 words); Business about $33 a month (50,000 words).";

const on = (v: unknown) => v === true || v === "true" || v === "on";

export const checkWeglotCode = (v: string) => (!String(v ?? "").trim() || WEGLOT_CODE.test(String(v).trim()) ? null : "Write the Weglot project code like wg_ followed by 32 letters or digits, or leave it empty.");

/** The Weglot code to load, or null (Off, or no valid code). */
export function translateSetup(s: Record<string, unknown>): string | null {
  if (!on(s.siteTranslateOn)) return null;
  const code = String(s.siteWeglotCode ?? "").trim();
  return WEGLOT_CODE.test(code) ? code : null;
}

/** The pages it may run on: never Admin or a customer's private links. */
export const translatePathOk = (path: string) => !/^\/(admin|pay|paid|invoice|unsubscribe|api)(\/|$)/.test(path);
