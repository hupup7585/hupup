import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { payQrOn, payQrSvg } from "@/lib/pay-qr";

/* New plan CR-8-2 / CR-A-81 (approved Dec 3, 2026): a QR of the order's pay link on the order page (payQrOn, Off). */
describe("CR-8-2 pay link QR code", () => {
  it("Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payQrOn).toBe(false);
    expect(payQrOn({})).toBe(false);
    expect(payQrOn({ payQrOn: true })).toBe(true);
  });
  it("makes an SVG picture on our own server", async () => {
    const svg = await payQrSvg("https://example.test/pay/1005?t=abc");
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    expect(svg).toMatch(/#000000/);
  });
  it("the order page shows it only while switched on, with money due, using the same pay link", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toMatch(/pq\.payQrOn\([\s\S]{0,120}due <= 0/);
    expect(page).toMatch(/payPageLink\(o\.id\)/);
    expect(page).toMatch(/Pay Link QR Code/);
  });
});
