/**
 * WB-46 (open question Q46, Dec 2, 2026): what the text sign-up, catalog and inquiry forms say when our database or a service
 * fails while the form is being sent. Admin "siteFormDownLine":
 *  - "today" (default): as today (the website's error page).
 *  - "draft": "Sorry, we could not finish that right now. Please try again in a few minutes or call us at {phone}."
 *  - "own": Abraham's own words (siteFormDownLineOwn; empty = as today).
 *  - "errorpage": the approved error-page sentence ("Please try again in a few minutes. For reservations or any
 *    questions, please call us at {phone}.").
 * The choice is read from the settings, which keep their last good copy for a short while; if they cannot be read at
 * all, the form behaves as today.
 */
export const FORM_DOWN_DRAFT = "Sorry, we could not finish that right now. Please try again in a few minutes or call us at {phone}.";

export async function formDownLine(): Promise<string | null> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as Record<string, unknown>;
    const mode = String(s.siteFormDownLine ?? "today");
    const phone = (await import("@/lib/config")).config.hotlineDisplay;
    if (mode === "draft") return FORM_DOWN_DRAFT.replace("{phone}", phone);
    if (mode === "errorpage") {
      const { ERROR_PAGE_LINE_BEFORE_PHONE } = await import("@/lib/error-page-copy");
      return `${ERROR_PAGE_LINE_BEFORE_PHONE} ${phone}.`;
    }
    if (mode === "own") return String(s.siteFormDownLineOwn ?? "").trim().replace("{phone}", phone) || null;
    return null;
  } catch {
    return null;
  }
}

/** Run a form step; on a failure, the chosen line (or, as today, the error is passed on). Next's own redirects pass. */
export async function withDownLine<T>(fn: () => Promise<T>, wrap: (line: string) => T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const digest = (e as { digest?: unknown })?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_")) throw e;
    console.error("[website form] could not finish", e);
    const line = await formDownLine();
    if (!line) throw e;
    return wrap(line);
  }
}
