import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Website-First Master Developer Specification (Dec 3, 2026), rule 4 and mandatory test 15: "Preview environment cannot
 * send real SMS or charge real cards." The preview site has its own Sola settings in Vercel and shares the live
 * database, so the guard is an Admin switch (previewNoMoney, Off = today) that acts only where VERCEL_ENV is
 * "preview". Every path that moves money is checked here; a fetcher that fails the test if it is ever called proves
 * nothing reached Sola or Stripe.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});

import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { PREVIEW_MONEY_MESSAGE, previewBlocksMoney, previewBlocksMoneyNow } from "@/lib/preview-money";
import { onlinePaymentReady } from "@/lib/sola";
import { phonePayOffered, solaVoid } from "@/lib/sola-phonepay";
import { stripeApi } from "@/lib/stripe";
import { backupStripeApi } from "@/lib/stripe-backup";
import { chargeSavedCard } from "@/lib/saved-card";
import { rememberPaOptions } from "@/lib/pa-options";

const preview = { VERCEL: "1", VERCEL_ENV: "preview", SOLA_PAYMENTSITE_NAME: "hupupsite", SOLA_API_KEY: "k", SOLA_PHONEPAY_PIN: "1234", STRIPE_REFUNDS_KEY: "sk_test_x" };
const production = { ...preview, VERCEL_ENV: "production" };
const neverCalled = (async () => {
  throw new Error("money call reached the processor");
}) as unknown as typeof fetch;

const withEnv = async (env: Record<string, string>, fn: () => Promise<void>) => {
  const before = { ...process.env };
  Object.assign(process.env, env);
  try {
    await fn();
  } finally {
    for (const k of Object.keys(env)) if (!(k in before)) delete process.env[k];
    Object.assign(process.env, before);
  }
};

beforeEach(() => {
  h.s = {};
  rememberPaOptions({});
});

describe("Website-First rule 4 / test 15: the preview site never moves money (Admin switch)", () => {
  it("Off by default (today), editable in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).previewNoMoney).toBe(false);
    expect(configDef("previewNoMoney")).toMatchObject({ mode: "edit", type: "bool", group: "Payments" });
  });

  it("Off: the preview site works like today (card page and phone payment offered)", async () => {
    expect(onlinePaymentReady(preview)).toBe(true);
    expect(phonePayOffered("+18455550100", { solaPhonePayOn: true, solaPhonePayOwnerOnly: false }, preview)).toBe(true);
    expect(await previewBlocksMoney(preview)).toBe(false);
  });

  it("On: the live site (production) is never affected", async () => {
    h.s = { previewNoMoney: true };
    rememberPaOptions({ previewNoMoney: true });
    expect(onlinePaymentReady(production)).toBe(true);
    expect(phonePayOffered("+18455550100", { solaPhonePayOn: true, solaPhonePayOwnerOnly: false, previewNoMoney: true } as never, production)).toBe(true);
    expect(await previewBlocksMoney(production)).toBe(false);
    expect(previewBlocksMoneyNow(production)).toBe(false);
  });

  it("On, preview: no Sola card page, no card payment by phone", async () => {
    h.s = { previewNoMoney: true };
    rememberPaOptions({ previewNoMoney: true });
    expect(onlinePaymentReady(preview)).toBe(false);
    expect(phonePayOffered("+18455550100", { solaPhonePayOn: true, solaPhonePayOwnerOnly: false, previewNoMoney: true } as never, preview)).toBe(false);
  });

  it("On, preview: void, refund-side Stripe calls, Stripe backup and saved-card charge are refused before reaching the processor", async () => {
    h.s = { previewNoMoney: true };
    await withEnv(preview, async () => {
      expect(await solaVoid("REF1", neverCalled, preview)).toEqual({ ok: false, error: PREVIEW_MONEY_MESSAGE });
      await expect(stripeApi("refunds", "POST", "/v1/refunds", { charge: "ch_1" }, { fetcher: neverCalled } as never)).rejects.toThrow(PREVIEW_MONEY_MESSAGE);
      await expect(backupStripeApi("POST", "/v1/checkout/sessions", {}, { fetcher: neverCalled, key: "sk_test_x" })).rejects.toThrow(PREVIEW_MONEY_MESSAGE);
      expect(await chargeSavedCard(1, 1000, null, neverCalled)).toEqual({ ok: false, message: PREVIEW_MONEY_MESSAGE });
    });
  });

  it("the Sola refund step checks the switch before calling Sola", async () => {
    const src = (await import("node:fs")).readFileSync("src/lib/refunds.ts", "utf8");
    const body = src.slice(src.indexOf("async function solaRefund("), src.indexOf("async function solaRefund(") + 400);
    expect(body).toContain("previewBlocksMoney()");
    expect(body.indexOf("previewBlocksMoney()")).toBeLessThan(body.indexOf("solaRefundOnly("));
  });

  it("On, preview: reading reports still works (a Stripe GET is not blocked by this switch)", async () => {
    h.s = { previewNoMoney: true };
    let called = false;
    const reader = (async () => ((called = true), new Response(JSON.stringify({ id: "x" })))) as unknown as typeof fetch;
    await withEnv(preview, async () => {
      await backupStripeApi("GET", "/v1/balance", {}, { fetcher: reader, key: "sk_test_x" });
    });
    expect(called).toBe(true);
  });
});
