/**
 * Payments phase plan, second step (Complete Rental System, payment QR code; approved Dec 3, 2026): the order's existing
 * payment link shown as a QR code on the Admin order page, so a customer standing in the office can scan it. Nothing is
 * sent, no status changes and no new words reach the customer: the code opens the same review-and-pay page a texted link
 * opens. Admin switch payLinkQrOn (Payments), Off by default (today: no code).
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";

/** Statuses the payment page takes payment for (as Send Payment Link by Text checks). */
export const QR_STATUSES = ["PENDING_PAYMENT", "ON_HOLD", "HOLD_EXPIRED"] as const;

export function payLinkQrShown(s: S, o: { status: string; dueCents: number }, preview: boolean): boolean {
  if (!on(s.payLinkQrOn) || preview) return false; // WF-4: never a payment link from the preview site
  return (QR_STATUSES as readonly string[]).includes(o.status) && o.dueCents > 0;
}

/** The QR code as an SVG string for the order's payment link, or null when it is not shown. */
export async function payLinkQrSvg(s: S, o: { id: number; status: string; dueCents: number }): Promise<string | null> {
  const { previewWriteGuardOn } = await import("@/lib/preview-write-guard");
  if (!payLinkQrShown(s, { status: o.status, dueCents: o.dueCents }, previewWriteGuardOn())) return null;
  try {
    const { payPageLink } = await import("@/lib/rental-terms");
    const QR = await import("qrcode");
    return await QR.toString(payPageLink(o.id), { type: "svg", errorCorrectionLevel: "M", margin: 2, width: 220 });
  } catch (e) {
    console.error("pay link QR code not made", o.id, e); // the order page still opens, without the code
    return null;
  }
}
