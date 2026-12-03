import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { payLinkQrShown, payLinkQrSvg } from "@/lib/pay-link-qr";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

/* Payments second step (approved Dec 3, 2026): the order's payment link as a QR code on the Admin order page.
   Off by default (today: no code); never on the preview site; only while the order waits for payment with money due. */
process.env.AUTH_SECRET ||= "test-secret-for-qr";
afterEach(() => {
  delete process.env.PREVIEW_WRITE_GUARD;
  delete process.env.VERCEL_ENV;
});

describe("Payment Link QR Code", () => {
  it("is Off by default and editable in Admin (Payments)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).payLinkQrOn).toBe(false);
    expect(configDefs().find((x) => x.key === "payLinkQrOn")).toMatchObject({ group: "Payments", label: "Payment Link QR Code on the Order Page" });
  });

  it("shows only when On, waiting for payment, money due, and not the preview site", () => {
    const s = { payLinkQrOn: true };
    expect(payLinkQrShown({}, { status: "PENDING_PAYMENT", dueCents: 100 }, false)).toBe(false);
    expect(payLinkQrShown(s, { status: "PENDING_PAYMENT", dueCents: 100 }, false)).toBe(true);
    expect(payLinkQrShown(s, { status: "ON_HOLD", dueCents: 100 }, false)).toBe(true);
    expect(payLinkQrShown(s, { status: "PENDING_PAYMENT", dueCents: 0 }, false)).toBe(false);
    for (const st of ["CONFIRMED", "CANCELLED", "NEEDS_ATTENTION", "DELIVERED"]) expect(payLinkQrShown(s, { status: st, dueCents: 100 }, false)).toBe(false);
    expect(payLinkQrShown(s, { status: "PENDING_PAYMENT", dueCents: 100 }, true)).toBe(false);
  });

  it("encodes the order's own signed payment link as an SVG; nothing on the preview site", async () => {
    const svg = await payLinkQrSvg({ payLinkQrOn: true }, { id: 42, status: "PENDING_PAYMENT", dueCents: 5000 });
    expect(svg).toMatch(/^<svg/);
    // the code is the payment page link for order number 1042 (the number people see)
    const { payPageLink } = await import("@/lib/rental-terms");
    expect(payPageLink(42)).toContain("/pay/1042?t=");
    expect(await payLinkQrSvg({}, { id: 42, status: "PENDING_PAYMENT", dueCents: 5000 })).toBeNull();
    process.env.PREVIEW_WRITE_GUARD = "on";
    process.env.VERCEL_ENV = "preview";
    expect(await payLinkQrSvg({ payLinkQrOn: true }, { id: 42, status: "PENDING_PAYMENT", dueCents: 5000 })).toBeNull();
  });

  it("the order page shows it without sending anything or changing the status", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    const i = page.indexOf("data-pay-link-qr");
    expect(i).toBeGreaterThan(0);
    const block = page.slice(page.lastIndexOf("{await (async () => {", i), i + 600);
    expect(block).not.toMatch(/sendPayLink|setOrderStatus|sendSms|sendEmail/);
    expect(block).toContain("Payment Link QR Code");
  });
});
