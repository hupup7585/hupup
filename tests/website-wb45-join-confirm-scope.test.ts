import { describe, expect, it, vi } from "vitest";

/* WB-45 (deep check website, Dec 2, 2026): what the sign-up confirmation switch covers. Based on:
 * Deep check Nov 30 03:00 Z7 (Abraham, Nov 30, 2026, 12:31 AM ET): "the sign-up confirmation text goes out only the
 * first time a number ever signs up (kept per number for good)". It was built for JOIN / START only: a website sign-up,
 * NOPROMO, then a website sign-up again sent the website confirmation twice.
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.19", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string; event?: string }) => (h.texts.push({ to: m.to, body: m.body, event: m.event }), { sent: true, ok: true, status: "sent" }),
}));

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";
import { saveSetting } from "@/lib/settings";
import { sendSeasonalJoinConfirm } from "@/lib/seasonal-confirm";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const confirmations = (to: string) => h.texts.filter((t) => t.to === to && t.body === WEBSITE_PROMO_SIGNED_UP_SMS).length;

describe("WB-45: sign-up confirmation switch, per channel", () => {
  it("(a) as built: switch off, a website sign-up still gets it, JOIN does not", async () => {
    await saveSetting("seasonalJoinConfirmOn" as never, false as never);
    await signUpWithCode(form({ phone: "845-555-0281", marketing: "on" }), h.texts);
    expect(confirmations("+18455550281")).toBe(1);
    expect(await sendSeasonalJoinConfirm("+18455550282")).toBe(false);
  });
  it("(c) all: switch off covers the website too", async () => {
    await saveSetting("seasonalJoinConfirmScope" as never, "all" as never);
    await signUpWithCode(form({ phone: "845-555-0283", marketing: "on" }), h.texts);
    expect(confirmations("+18455550283")).toBe(0);
  });
  it("(c) all with the switch on: the website gets it once", async () => {
    await saveSetting("seasonalJoinConfirmOn" as never, true as never);
    await signUpWithCode(form({ phone: "845-555-0284", marketing: "on" }), h.texts);
    expect(confirmations("+18455550284")).toBe(1);
    await saveSetting("seasonalJoinConfirmScope" as never, "asBuilt" as never);
  });
});
