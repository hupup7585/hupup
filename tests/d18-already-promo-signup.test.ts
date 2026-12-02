import { describe, expect, it, vi } from "vitest";

/*
 * Decision D18 (Abraham, Nov 29, 2026, 2:55 PM ET): on the website text sign-up, a phone number already signed up for
 * promotional texts sees exactly "This phone number is already signed up for our text offers.", gets no text, and never
 * sees "Check your phone and reply YES to our text". In-memory database; every text the site would send is caught.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[], state: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.18", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { ok: true, status: "sent" }),
}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useActionState: () => [h.state, () => {}, false] }));

import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
import SignUpForm from "@/app/text-alerts/SignUpForm";
import { ALREADY_PROMO_LINE, WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const page = (state: Record<string, unknown>) => {
  h.state = state;
  return renderToStaticMarkup(createElement(SignUpForm, { transactionalText: "t", marketingText: "m", smsNumber: "(845) 777-7585", disabledReason: null, v3: true }));
};
const signedUp = async (phone: string) => {
  await db.insert(schema.customers).values({ phone, name: "Test", marketingOptIn: true, marketingOptInAt: new Date() });
};

describe("D18: already signed up for promotional texts", () => {
  it("Abraham's exact words", () => {
    expect(ALREADY_PROMO_LINE).toBe("This phone number is already signed up for our text offers.");
  });

  it("promotions box only: his line, no text sent, no YES request saved, never 'Check your phone'", async () => {
    await signedUp("+18455550181");
    h.texts.length = 0;
    const r = await signUpWithCode(form({ phone: "8455550181", marketing: "on" }), h.texts);
    expect(r).toEqual({ ok: true, alreadyPromo: true, verified: true }); // after the code (phone check)
    expect(h.texts).toEqual([]);
    expect(await db.select().from(schema.smsReenrollRequests).where(eq(schema.smsReenrollRequests.phone, "+18455550181"))).toEqual([]);
    const html = page(r);
    expect(html).toContain(ALREADY_PROMO_LINE);
    expect(html).not.toContain("Check your phone");
    expect(html).not.toContain("reply YES");
    expect(html).not.toContain("Almost done");
  });

  it("both boxes: the order texts sign-up goes on as usual (its own confirmation only), plus his line, never 'Check your phone'", async () => {
    await signedUp("+18455550182");
    h.texts.length = 0;
    const r = await signUpWithCode(form({ phone: "8455550182", marketing: "on", transactional: "on" }), h.texts);
    expect(r).toMatchObject({ ok: true, orders: true, promo: false, alreadyPromo: true });
    expect(h.texts).toHaveLength(1); // the order texts confirmation; nothing for the promotions box
    expect(h.texts[0].body).not.toMatch(/YES/);
    const html = page(r);
    expect(html).toContain(ALREADY_PROMO_LINE);
    expect(html).not.toContain("Check your phone");
    expect(html).toContain("A confirmation text is on its way. You may reply STOP at any time to unsubscribe."); // Abraham, Nov 30, 12:29 AM
  });

  it("a number not on the promotions list: signed up right away with Abraham's confirmation text (decision 17), never 'Check your phone'", async () => {
    h.texts.length = 0;
    const r = await signUpWithCode(form({ phone: "8455550183", marketing: "on" }), h.texts);
    expect(r).toMatchObject({ ok: true, promo: true });
    expect(r.alreadyPromo).toBeFalsy();
    expect(h.texts).toHaveLength(1);
    const html = page(r);
    expect(h.texts[0].body).toBe(WEBSITE_PROMO_SIGNED_UP_SMS);
    expect(html).toContain("Your phone number has successfully joined our promos."); // Abraham, Nov 30, 10:16 PM ET (phone check)
    expect(html).not.toContain("Check your phone");
    expect(html).not.toContain(ALREADY_PROMO_LINE);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455550183"));
    expect(c.marketingOptIn).toBe(true); // decision 17: website sign-ups need no YES
  });
});
