import QRCode from "qrcode";

/**
 * New plan CR-8-2 / CR-A-81 (approved Dec 3, 2026): a QR code of the order's own pay link on the Admin order page, so a
 * customer at the counter or at the door can scan it with their phone. Behind payQrOn (All Settings, Payments, Off).
 * It opens exactly the same pay link staff already send (payPageLink), so it charges nothing by itself. Free (the
 * qrcode package, MIT), made on our own server; nothing is sent anywhere.
 */
type St = Record<string, unknown> | null | undefined;
export const payQrOn = (st: St) => st?.payQrOn === true;

/** The QR as an SVG picture (dark squares on white, so it scans in dark mode too). */
export async function payQrSvg(link: string): Promise<string> {
  return QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#ffffff" } });
}
