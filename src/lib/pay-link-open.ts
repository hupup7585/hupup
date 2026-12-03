/**
 * Deep check W-02 (Dec 2, 2026): texting apps (iMessage, Android Messages, WhatsApp...) fetch a payment link to draw its
 * preview the moment the text arrives. Today that fetch counts as "the customer opened the link": holds are kept, a link
 * refused for Shabbes gets its held hour, and so on, without the customer ever looking.
 *
 * Admin switch "payLinkRealOpenOnly" (Payments), default Off = today. On:
 *  - a request from a known preview robot (list "payLinkPreviewBots", editable) gets a bare page and changes nothing;
 *  - opening the page itself changes nothing; the page's small script tells us once it is really on screen and the
 *    customer touches, scrolls or types (or, for the straight-to-card step, as soon as it is on screen), and only then
 *    are the same steps as today run (recordRealOpen below).
 */
import { getPaymentGroup } from "@/lib/orders";
import { PREVIEW_BOTS_DEFAULT } from "@/lib/pay-link-bots";
import { holdForCardPage, keepHoldWhileActive, linkExpired, linkRulesActive } from "@/lib/late-payment";

export { PREVIEW_BOTS_DEFAULT };

async function settings(): Promise<Record<string, unknown>> {
  const { getSettings } = await import("@/lib/settings");
  return (await getSettings()) as Record<string, unknown>;
}

/** Is the switch on (count a link as opened only when the customer really opens it)? Off (default) = today. */
export async function realOpenOnly(): Promise<boolean> {
  try {
    const v = (await settings()).payLinkRealOpenOnly;
    return v === true || v === "on" || v === "true";
  } catch {
    return false;
  }
}

export function botList(v: unknown): string[] {
  const s = typeof v === "string" ? v : Array.isArray(v) ? v.join("\n") : PREVIEW_BOTS_DEFAULT;
  return s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
}

/** A known link-preview robot (case does not matter); an empty user agent counts as one too. */
export function isPreviewBot(userAgent: string | null | undefined, list: string[] = botList(PREVIEW_BOTS_DEFAULT)): boolean {
  const ua = (userAgent ?? "").toLowerCase();
  if (!ua.trim()) return true;
  return list.some((b) => ua.includes(b.toLowerCase()));
}

export async function previewBot(userAgent: string | null | undefined): Promise<boolean> {
  let list: string[];
  try {
    list = botList((await settings()).payLinkPreviewBots);
  } catch {
    list = botList(PREVIEW_BOTS_DEFAULT);
  }
  return isPreviewBot(userAgent, list);
}

/**
 * The customer really has the page on screen: the same steps the page runs on opening today, in the same order.
 * mode "card": the page goes straight on to the secure card page (no Terms and no billing box), so the card-page
 * minutes are given too, exactly as today. Returns whether a link refused for Shabbes was brought back (page reloads).
 */
export async function recordRealOpen(orderId: number, mode: "page" | "card", now = new Date()): Promise<{ changed: boolean }> {
  let g = await getPaymentGroup(orderId);
  if (!g) return { changed: false };
  const ids = g.orders.map((d) => d.order.id);
  const pc = await import("@/lib/payments-closed");
  const closed = g.due > 0 || (linkRulesActive() && (await linkExpired(g.orders))) ? await pc.paymentsClosed() : null;
  if (closed) {
    if (closed.until) await pc.holdRefusedLinkForShabbes(ids, closed.until);
    await pc.holdSentLinksOverShabbes();
    return { changed: false };
  }
  await pc.holdSentLinksOverShabbes();
  const reopened = (await pc.reopenRefusedShabbesLink(ids)).length > 0;
  if (reopened) g = (await getPaymentGroup(orderId)) ?? g;
  const rules = linkRulesActive();
  if (rules && (await linkExpired(g.orders))) return { changed: reopened };
  if (rules) await keepHoldWhileActive(ids, now);
  if (rules && mode === "card") await holdForCardPage(ids, now);
  return { changed: reopened };
}
