import { beforeAll, describe, expect, it, vi } from "vitest";

/* W2 (Abraham, Dec 4, 2026): safety rules signed online before delivery. Switch safetyRulesOnline, Off (and Documents
   must be on). Built on sign-docs as it is. The link is sent only with the Owner's words and order-text consent; the page
   keeps the typed name, tick, drawn signature, time and IP. In-memory database; nothing is sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sms: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<typeof import("@/lib/sms-consent")>()), orderTextsStopped: async () => false, consentState: async () => ({ transactional: { action: "opt_in" } }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async (_t: string, b: string) => (h.sms.push(b), { sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as D from "@/lib/sign-docs";
import { DRAFT_SAFETY_LINK_WORDS, DRAFT_SAFETY_REMIND_WORDS, DRAFT_SIGN_WORDS, SAFETY_EVIDENCE, checkSafetyWords, checkSignWords, cleanSignature, ipOf, runSafetyRules, safetyRules, signOnline, signWords } from "@/lib/safety-rules";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
let tpl = 0, orderId = 0;
const on = () => ({ safetyRulesOnline: true, signDocsOn: true, safetyRulesTemplate: String(tpl), safetyRulesWords: "Hup Up Attractions: please sign the safety rules for {date}: {link}" });
beforeAll(async () => {
  tpl = (await D.saveTemplate({ kind: "waiver", name: "Safety Rules", text: "## Bounce House Rules [required]\nNo shoes.\n## Water Rules [initials]\nAdults watch at all times.", fieldsText: "", options: {} }, { userId: 1, role: "owner" })) as number;
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550143", name: "Test" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-08", status: "CONFIRMED" } as never).returning();
  orderId = o.id;
});

describe("W2: safety rules signed online", () => {
  it("Off to start; needs Documents on too", () => {
    expect(SETTING_DEFAULTS.safetyRulesOnline).toBe(false);
    expect(SETTING_DEFAULTS.safetyRulesRemindOn).toBe(false);
    expect(SETTING_DEFAULTS.safetyRulesWords).toBe("");
    expect(safetyRules({}).on).toBe(false);
    expect(safetyRules({ safetyRulesOnline: true }).on).toBe(false);
    expect(safetyRules({ safetyRulesOnline: true, signDocsOn: true }).on).toBe(true);
    expect(safetyRules({}).draw).toBe("required");
  });

  it("draft words: checked, no contractions; page draft only on previews", () => {
    expect(checkSafetyWords(DRAFT_SAFETY_LINK_WORDS)).toBeNull();
    expect(checkSafetyWords(DRAFT_SAFETY_REMIND_WORDS)).toBeNull();
    expect(checkSafetyWords("Sign here please")).toMatch(/\{link\}/);
    expect(checkSignWords("heading: Rules")).toBeNull();
    expect(checkSignWords("color: x")).toMatch(/Names/);
    for (const w of [DRAFT_SAFETY_LINK_WORDS, DRAFT_SAFETY_REMIND_WORDS, ...Object.values(DRAFT_SIGN_WORDS)]) expect(w).not.toMatch(/n't|'re|'ll|Oops|[A-Z]{3,}/);
    expect(signWords(on(), { VERCEL_ENV: "preview" })).toEqual(DRAFT_SIGN_WORDS);
    expect(signWords(on(), { VERCEL_ENV: "production" })).toBeNull();
  });

  it("signature and IP checks", () => {
    expect(cleanSignature("")).toBeNull();
    expect(cleanSignature(PNG)).toBe(PNG);
    expect(() => cleanSignature("data:image/svg+xml;base64,PHN2Zz4=")).toThrow();
    expect(() => cleanSignature(`data:image/png;base64,${"A".repeat(200_001)}`)).toThrow();
    expect(ipOf(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
    expect(ipOf(new Headers({ "x-forwarded-for": "<script>" }))).toBeNull();
  });

  it("Off: the job does nothing; without words nothing is sent", async () => {
    h.s = {};
    expect((await runSafetyRules(new Date("2026-12-03T17:00:00Z"))).skipped).toBe("switch off");
    h.s = { ...on(), safetyRulesWords: "" };
    expect((await runSafetyRules(new Date("2026-12-03T17:00:00Z"))).skipped).toBe("words not saved");
    expect(h.sms).toHaveLength(0);
  });

  it("On: makes the document and sends the link once; not on Shabbos", async () => {
    h.s = on();
    expect((await runSafetyRules(new Date("2026-12-05T17:00:00Z"))).skipped).toBe("Shabbos or Yom Tov");
    expect(await runSafetyRules(new Date("2026-12-03T17:00:00Z"))).toMatchObject({ made: 1, sent: 1 });
    expect(h.sms[0]).toMatch(/^Hup Up Attractions: please sign the safety rules for Tuesday, December eighth: .*\/sign\/[\w-]{20,40}$/);
    expect(await runSafetyRules(new Date("2026-12-03T20:00:00Z"))).toMatchObject({ made: 0, sent: 0 });
  });

  it("the reminder: once, the day before, only while not signed", async () => {
    h.s = { ...on(), safetyRulesRemindOn: true, safetyRulesRemindWords: "Reminder for {date}: {link}" };
    expect((await runSafetyRules(new Date("2026-12-06T17:00:00Z"))).reminded).toBe(0); // two days before
    expect((await runSafetyRules(new Date("2026-12-07T17:00:00Z"))).reminded).toBe(1);
    expect((await runSafetyRules(new Date("2026-12-07T20:00:00Z"))).reminded).toBe(0);
    expect(h.sms.at(-1)).toMatch(/^Reminder for Tuesday, December eighth: /);
  });

  it("signing online keeps name, ticks, drawn signature, time and IP; refuses what is missing", async () => {
    h.s = on();
    const [d] = await D.docsForOrders([orderId]);
    const base = { name: "Test Customer", agreed: { "0": true }, initials: { "1": "TC" }, fields: {}, signature: PNG, ip: "203.0.113.5", userAgent: "test" };
    await expect(signOnline(d.token, { ...base, signature: "" }, h.s)).rejects.toThrow(/draw your signature/);
    await expect(signOnline(d.token, { ...base, agreed: {} }, h.s)).rejects.toThrow(/tick to agree/);
    await expect(signOnline(d.token, base, {})).rejects.toThrow(/turned off/);
    await signOnline(d.token, base, h.s, new Date("2026-12-07T18:00:00Z"));
    const after = await D.docById(d.id);
    expect(after).toMatchObject({ status: "signed", signerName: "Test Customer", signedHow: "link" });
    expect(D.statusLabel(after!)).toBe("Signed");
    const [ev] = (await db.select().from(schema.auditLog)).filter((r) => r.action === SAFETY_EVIDENCE);
    expect(ev.after).toMatchObject({ ip: "203.0.113.5", signature: PNG, at: "2026-12-07T18:00:00.000Z" });
    await expect(signOnline(d.token, base, h.s)).rejects.toThrow(/not open/);
  });

  it("the page: Off shows not found; noindex with its own fixed title; one H1, no uppercase styling", async () => {
    const { default: Page, metadata } = await import("@/app/sign/[token]/page");
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(Object.values(FIXED_PAGE_TITLES)).toContain(metadata.title);
    h.s = {};
    await expect(Page({ params: Promise.resolve({ token: "x".repeat(24) }), searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
    const src = readFileSync("src/app/sign/[token]/page.tsx", "utf8");
    expect(src.match(/<h1/g)).toHaveLength(1);
    expect(src).not.toMatch(/uppercase|Middletown/);
  });
});
