import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Decided items, Other section (Hark for Abraham, Dec 2, 2026): every decision stays the default; each listed
   alternative is a choice in Admin, off by default, and works when chosen. */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({ ...(await orig<typeof import("@/lib/sms")>()), sendMessage: async (i: { to: string; body: string; event?: string }) => (h.sms.push(i), { sent: true, messageId: 0 }) }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { handleInboundSms } from "@/lib/sms-inbound";
import { configDef } from "@/lib/config-registry";
import { CHOICE_NOTES } from "@/lib/choice-notes";
import { CODE_SWITCHES } from "@/lib/code-switches";
import { brandedEmail, defaultSignature, EMAIL_TAGLINE, INVOICE_TAGLINE } from "@/lib/email-brand";
import { GEO_ORDERS, geocodeDetail } from "@/lib/delivery-areas";
import { checkJobEveryHours, jobEveryHours } from "@/lib/job-settings";
import { runJob } from "@/lib/jobs";

process.env.TWILIO_PHONE_NUMBER = "+18454157585";
let n = 0;
let phone = "";
const text = (Body: string) => handleInboundSms({ From: phone, To: "+18454157585", Body, MessageSid: `SMdec${++n}` });
const set = async (k: string, v: unknown) => (await saveSetting(k as never, v as never), clearSettingsCache());
beforeEach(() => {
  phone = `+1845558${String(1000 + ++n).slice(-4)}`;
  h.sms.length = 0;
});

describe("defaults keep every decision exactly", () => {
  it("each alternative starts as today's way", () => {
    const want = { promoSecondNumber: "", startJoinMode: "instant", joinConfirmWhen: "first_time", restTextHold: "promos_only", stopFooterEvery: "first_text", emailTagline: "slogan", geoOrder: "google_census_osm", jobEveryHours: "" };
    for (const [k, v] of Object.entries(want)) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(v);
    for (const id of ["promo_second_number", "twilio_scheduling"]) expect(CODE_SWITCHES.find((c) => c.id === id)).toMatchObject({ today: false, sensitive: true });
  });
  it("each alternative shows in Admin (All Settings) with a note for every choice", () => {
    for (const k of ["startJoinMode", "joinConfirmWhen", "restTextHold", "stopFooterEvery", "emailTagline", "geoOrder"]) {
      const d = configDef(k)!;
      expect(d.mode, k).toBe("edit");
      expect([...(d.choices ?? [])].sort()).toEqual(Object.keys(CHOICE_NOTES[k]).sort());
    }
    expect(configDef("promoSecondNumber")!.mode).toBe("edit");
    expect(configDef("jobEveryHours")!.mode).toBe("edit");
  });
});

describe("O4 / O5: START and JOIN", () => {
  it("instant (default): JOIN signs up right away; yes_confirm: JOIN asks YES first and signs up nothing yet", async () => {
    await db.insert(schema.customers).values({ name: "A", phone } as never);
    await text("JOIN");
    expect((await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0].marketingOptIn).toBe(true);
    await set("startJoinMode", "yes_confirm");
    phone = "+18455587777";
    await db.insert(schema.customers).values({ name: "B", phone } as never);
    await text("JOIN");
    expect((await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0].marketingOptIn).toBe(false);
    expect(h.sms.some((m) => m.event === "promo_confirm_request")).toBe(true);
    await set("startJoinMode", "instant");
  });
  it("first_time (default) vs every_join: the confirmation on a second sign-up", () => {
    const src = readFileSync("src/lib/seasonal-confirm.ts", "utf8");
    expect(src).toContain('joinConfirmWhen === "every_join"');
    expect(src).toContain("if (!every && (await gotSeasonalJoinConfirm(phone))) return false;");
  });
});

describe("O7 / O10 / O1 / O8: texts", () => {
  it("the hold, the STOP line, the second number and Twilio scheduling are read from their settings", () => {
    const src = readFileSync("src/lib/sms.ts", "utf8");
    expect(src).toContain('(await restTextHold()) === "all"');
    expect(src).toContain('["login_code", "switch_code"]');
    expect(src).toContain("(await stopLineEvery()) || (await neverTexted(to))");
    expect(src).toContain('codeSwitch("promo_second_number", false)');
    expect(src).toContain('codeSwitch("twilio_scheduling", false)');
  });
});

describe("O13: catalog as one text with a link", () => {
  it("link: the first text with the catalog PDF link; with no PDF uploaded, as today", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const { catalogTextMessages } = await import("@/lib/catalog-send");
    await set("catalogTextItems", JSON.stringify([{ photo: "/api/catalog-photo/catalog/text/p1.jpg", text: "P1" }]));
    await set("catalogTextMode", "link");
    expect(await catalogTextMessages("Hi")).toHaveLength(2);
    await db.insert(schema.catalogFiles).values({ fileName: "Catalog.pdf", sizeBytes: 1000, complete: true, current: true });
    const withPdf = await catalogTextMessages("Hi");
    expect(withPdf).toHaveLength(1);
    expect(withPdf[0].body).toMatch(/^Hi\nhttps:\/\/hupup\.example\/catalog\/\d+\.pdf$/);
    await set("catalogTextMode", "series");
  });
});

describe("O17: the email tagline", () => {
  it("slogan (default) = today's signature; invoice and none change only that line", () => {
    expect(defaultSignature()).toContain(EMAIL_TAGLINE);
    expect(defaultSignature("invoice")).toContain(INVOICE_TAGLINE);
    expect(defaultSignature("invoice")).not.toContain(EMAIL_TAGLINE);
    expect(defaultSignature("none")).not.toContain(EMAIL_TAGLINE);
    expect(brandedEmail("Hi", { baseUrl: "https://x.example", tagline: "invoice" }).text).toContain(INVOICE_TAGLINE);
    expect(brandedEmail("Hi", { baseUrl: "https://x.example" }).text).toContain(EMAIL_TAGLINE);
  });
});

describe("O20: the order of the map services", () => {
  it("today: Census, then Open Street Map; another order asks Open Street Map first", async () => {
    expect(GEO_ORDERS.google_census_osm).toEqual(["google", "census", "openstreetmap"]);
    const fetcher = (async () => new Response("[]", { status: 200 })) as unknown as typeof fetch;
    expect((await geocodeDetail("1 Nowhere Rd, Monroe NY", fetcher, { fresh: true })).tried).toEqual(["census", "openstreetmap"]);
    expect((await geocodeDetail("2 Nowhere Rd, Monroe NY", fetcher, { fresh: true, order: "osm_census_google" })).tried).toEqual(["openstreetmap", "census"]);
  });
});

describe("O23: jobs that run less often", () => {
  it("blank (default) = every run; a job set to 6 hours runs once, then waits; locked jobs cannot be slowed", async () => {
    expect(jobEveryHours({})).toEqual({});
    expect(checkJobEveryHours(JSON.stringify({ "Release ended holds": 6 }))).toMatch(/can be slowed/);
    expect(checkJobEveryHours(JSON.stringify({ "Address re-checks": 0 }))).toMatch(/whole hours/);
    await set("jobEveryHours", JSON.stringify({ "Address re-checks": 6 }));
    let runs = 0;
    await runJob("Address re-checks", async () => ++runs);
    await runJob("Address re-checks", async () => ++runs);
    expect(runs).toBe(1);
    let held = 0;
    await runJob("Held texts", async () => ++held);
    await runJob("Held texts", async () => ++held);
    expect(held).toBe(2);
  });
});
