import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 11:58 B8 (website, claude/bold-ride-b340xq): the sign-up page said "A confirmation text is on its
 * way" when no text was sent. A11 covered a repeat order-texts sign-up; left: a number signing up for promotions again
 * (after STOP) gets no text, by Abraham's Z7 rule (the confirmation only the first time ever), and a send that is
 * refused or fails. The line now shows only when a text really went out or waits to go out (held for quiet hours or
 * Shabbos). Only Abraham's approved words; no new words. In-memory database; every text is caught.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], state: {} as Record<string, unknown>, ip: 1, result: { sent: true } as { sent: boolean; held?: boolean } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": `198.51.100.${h.ip++}`, "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), h.result),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));

import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { signUpForTexts } from "@/app/text-alerts/actions";
import SignUpForm from "@/app/text-alerts/SignUpForm";
import { markSeasonalConfirmSent } from "@/lib/seasonal-confirm";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const page = (state: Record<string, unknown>) => {
  h.state = state;
  return renderToStaticMarkup(createElement(SignUpForm, { transactionalText: "t", marketingText: "m", smsNumber: "(845) 415-7585", disabledReason: null, v3: true }));
};
const LINE = "A confirmation text is on its way. You may reply STOP at any time to unsubscribe.";
const THANKS = "Thank you, you are now signed up.";

describe("B8: 'on its way' only when a text went out", () => {
  it("promotions again after STOP (the confirmation was sent before): no text, no 'on its way'", async () => {
    h.texts.length = 0;
    h.result = { sent: true };
    await markSeasonalConfirmSent("+18455551801");
    const r = await signUpForTexts({}, form({ phone: "8455551801", marketing: "on" }));
    expect(h.texts).toHaveLength(0);
    expect(r).toMatchObject({ ok: true, promo: true, textSent: false });
    const html = page(r);
    expect(html).toContain(THANKS);
    expect(html).not.toContain(LINE);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455551801"));
    expect(c?.marketingOptIn).toBe(true); // still signed up
  });

  it("first promotions sign-up: the text and the line", async () => {
    h.texts.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455551802", marketing: "on" }));
    expect(h.texts).toHaveLength(1);
    expect(page(r)).toContain(LINE);
  });

  it("held for quiet hours or Shabbos counts as on its way; a refused or failed send does not", async () => {
    h.result = { sent: false, held: true };
    expect(page(await signUpForTexts({}, form({ phone: "8455551803", transactional: "on" })))).toContain(LINE);
    h.result = { sent: false };
    const r = await signUpForTexts({}, form({ phone: "8455551804", transactional: "on" }));
    expect(r).toMatchObject({ ok: true, textSent: false });
    const html = page(r);
    expect(html).toContain(THANKS);
    expect(html).not.toContain(LINE);
    h.result = { sent: true };
  });
});
