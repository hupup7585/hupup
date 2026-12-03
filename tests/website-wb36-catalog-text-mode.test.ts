import { describe, expect, it, vi } from "vitest";

/* WB-36 (deep check website, Dec 2, 2026): how "Text me the catalog" proves the number, per option. */
const h = vi.hoisted(() => ({ catalog: [] as string[], texts: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.36", "user-agent": "UA", referer: "https://hupupattractions.com/" }) }));
vi.mock("@/lib/catalog-send", async (orig) => ({
  ...(await orig<typeof import("@/lib/catalog-send")>()),
  replyToCatalogText: async (to: string) => (h.catalog.push(to), { replied: true, reason: null }),
}));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string; event?: string }) => (h.texts.push({ to: m.to, body: m.body, event: m.event }), { sent: true, ok: true, status: "sent" }),
}));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { textCatalogAction, verifyCatalogCodeAction } from "@/app/catalog-actions";
import { CATALOG_REPLY_ASK_DRAFT, catalogTextMode, takeCatalogReply } from "@/lib/catalog-text-mode";
import { MAX_WRONG_TRIES } from "@/lib/signup-code";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const codeTo = (p: string) => h.texts.filter((t) => t.to === p && t.event === "signup_code").at(-1)?.body.match(/\d{6}/)?.[0] ?? "";

describe("WB-36: Text me the catalog", () => {
  it("(a) today (default): the ticked box sends the catalog", async () => {
    expect(await catalogTextMode()).toBe("today");
    expect((await textCatalogAction(null, form({ phone: "8455550361", consent: "yes" }))).ok).toBe(true);
    expect(h.catalog).toEqual(["+18455550361"]);
  });

  it("(b) code: a code first; a wrong code sends nothing; the right one sends the catalog once, consent says verified", async () => {
    await saveSetting("siteCatalogTextMode" as never, "code" as never);
    const r = await textCatalogAction(null, form({ phone: "8455550362", consent: "yes" }));
    expect(r).toMatchObject({ ok: true, codeSent: true, phone: "8455550362" });
    expect(h.catalog).not.toContain("+18455550362");
    const wrong = await verifyCatalogCodeAction(null, form({ phone: "8455550362", code: "000000" === codeTo("+18455550362") ? "111111" : "000000" }));
    expect(wrong).toMatchObject({ ok: false, codeSent: true });
    expect(h.catalog).not.toContain("+18455550362");
    expect((await verifyCatalogCodeAction(null, form({ phone: "8455550362", code: codeTo("+18455550362") }))).ok).toBe(true);
    expect(h.catalog.filter((p) => p === "+18455550362")).toHaveLength(1);
    const [c] = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455550362"));
    expect(c.response).toBe("checked, verified by code");
    // the same code cannot be used again
    expect((await verifyCatalogCodeAction(null, form({ phone: "8455550362", code: codeTo("+18455550362") }))).ok).toBe(false);
  });

  it("(b) code: 5 wrong tries end the code", async () => {
    await textCatalogAction(null, form({ phone: "8455550363", consent: "yes" }));
    const right = codeTo("+18455550363");
    const bad = right === "123456" ? "654321" : "123456";
    for (let i = 0; i < MAX_WRONG_TRIES; i++) await verifyCatalogCodeAction(null, form({ phone: "8455550363", code: bad }));
    expect((await verifyCatalogCodeAction(null, form({ phone: "8455550363", code: right }))).ok).toBe(false);
    expect(h.catalog).not.toContain("+18455550363");
  });

  it("(b) a texts sign-up code cannot be used for the catalog", async () => {
    const { createSignUpCode } = await import("@/lib/signup-code");
    const made = await createSignUpCode({ phone: "+18455550364", ip: null, userAgent: null, orders: true, promo: false, firstName: "", pageUrl: "https://x/text-alerts" });
    if (made === "limit") throw new Error("limit");
    expect((await verifyCatalogCodeAction(null, form({ phone: "8455550364", code: made.code }))).ok).toBe(false);
    expect(h.catalog).not.toContain("+18455550364");
  });

  it("(c) email only: Text me the catalog sends nothing; the form is hidden", async () => {
    await saveSetting("siteCatalogTextMode" as never, "email" as never);
    expect((await textCatalogAction(null, form({ phone: "8455550365", consent: "yes" }))).ok).toBe(false);
    expect(h.catalog).not.toContain("+18455550365");
    expect(readFileSync("src/components/site/CatalogRequest.tsx", "utf8")).toContain('textMode !== "email" && !codeFor');
  });

  it("(d) reply: one ask text (draft off the live site), the catalog only after a CATALOG reply, once", async () => {
    await saveSetting("siteCatalogTextMode" as never, "reply" as never);
    expect((await textCatalogAction(null, form({ phone: "8455550366", consent: "yes" }))).ok).toBe(true);
    expect(h.texts.filter((t) => t.to === "+18455550366").map((t) => t.body)).toEqual([CATALOG_REPLY_ASK_DRAFT]);
    expect(h.catalog).not.toContain("+18455550366");
    expect(await takeCatalogReply("+18455550366")).toBe(true);
    expect(await takeCatalogReply("+18455550366")).toBe(false); // once
    expect(await takeCatalogReply("+18455550367")).toBe(false); // never asked
    expect(readFileSync("src/lib/sms-inbound.ts", "utf8")).toContain("if (await takeCatalogReply(from)) {");
  });

  it("(d) on the live site with no approved words: today's way", async () => {
    expect(await catalogTextMode({ VERCEL_ENV: "production" })).toBe("today");
    await saveSetting("siteCatalogReplyAskText" as never, "Hup Up Attractions: reply CATALOG for our catalog." as never);
    expect(await catalogTextMode({ VERCEL_ENV: "production" })).toBe("reply");
    await saveSetting("siteCatalogTextMode" as never, "code" as never);
    expect(await catalogTextMode({ VERCEL_ENV: "production" })).toBe("today"); // code box words not approved yet
    await saveSetting("siteCatalogTextMode" as never, "today" as never);
  });
});
