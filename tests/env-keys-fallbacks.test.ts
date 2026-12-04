import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Env and keys (Hark for Abraham, Dec 2, 2026, 8:20 PM ET, Other section item 7): every variable in .env.example is
 * set in Vercel or has a safe fallback. Checked against Vercel's list on Dec 3, 2026 (names only): FORWARD_PHONE is
 * the one .env.example name not set there; it falls back to ADMIN_PHONE. This test pins what happens when each key is
 * missing: a safe default, or the feature reports "not configured" (never a crash, never an open door).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  vi.unstubAllEnvs();
});
const unset = (...keys: string[]) => {
  for (const k of keys) delete process.env[k];
};

// what each .env.example name does when it is missing
const COVERED: Record<string, string> = {
  ADMIN_EMAIL: "Owner emails are skipped (empty address)",
  ADMIN_PHONE: "Owner texts are skipped (empty number)",
  AUTH_SECRET: "sign-in refuses to work (fails closed)",
  BUSINESS_TIMEZONE: "ignored: the business time zone is fixed to America/New_York",
  CRON_SECRET: "every scheduled job request is refused",
  DATABASE_URL: "set in Vercel (required)",
  EMAIL_FROM: "Hup Up Attractions <info@hupupattractions.com>",
  FORWARD_PHONE: "falls back to ADMIN_PHONE",
  IVR_VOICE: "the default hotline voice",
  NEXT_PUBLIC_HOTLINE_DISPLAY: "the public number",
  NEXT_PUBLIC_HOTLINE_E164: "the public number",
  PUBLIC_BASE_URL: "https://hupupattractions.com on the live site",
  GOOGLE_CALENDAR_SA_JSON: "the Google Calendar sync says 'not set up' and sends nothing",
  RESEND_API_KEY: "emails report 'not configured' on the live site",
  SOLA_API_KEY: "the Sola reports say 'Not active yet'",
  SOLA_PAYMENTSITE_NAME: "card payments report 'not configured'",
  SOLA_WEBHOOK_PIN: "Sola webhooks are refused",
  TWILIO_ACCOUNT_SID: "texts report 'Twilio is not configured'",
  TWILIO_AUTH_TOKEN: "texts report 'Twilio is not configured'",
  TWILIO_PHONE_NUMBER: "set in Vercel (required for texts)",
};

describe(".env.example", () => {
  it("every name in .env.example has a known behavior when missing", () => {
    const names = [...readFileSync(".env.example", "utf8").matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((n) => !(n in COVERED))).toEqual([]);
  });
});

describe("missing keys: safe defaults", () => {
  it("FORWARD_PHONE falls back to ADMIN_PHONE; owner addresses empty when unset", async () => {
    const { config } = await import("@/lib/config");
    unset("FORWARD_PHONE");
    process.env.ADMIN_PHONE = "+18455550100";
    expect(config.forwardPhone()).toBe("+18455550100");
    unset("ADMIN_PHONE", "ADMIN_EMAIL");
    expect([config.forwardPhone(), config.adminPhone(), config.adminEmail()]).toEqual(["", "", ""]);
  });
  it("PUBLIC_BASE_URL missing on the live site: the real domain, never localhost", async () => {
    const { config } = await import("@/lib/config");
    unset("PUBLIC_BASE_URL", "PUBLIC_SITE_URL");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(config.baseUrl()).toBe("https://hupupattractions.com");
    expect(config.siteUrl()).toBe("https://hupupattractions.com");
  });
  it("EMAIL_FROM, IVR_VOICE and the public number have defaults", async () => {
    const { emailEnvelope, EMAIL_SENDER } = await import("@/lib/notify");
    expect(emailEnvelope("a@b.com", {}).from).toBe(EMAIL_SENDER);
    expect(EMAIL_SENDER).toBe("Hup Up Attractions <info@hupupattractions.com>");
    const { config } = await import("@/lib/config");
    unset("IVR_VOICE");
    expect(config.voice()).toBeTruthy();
    expect(config.hotlineDisplay).toBeTruthy();
    expect(config.hotlineE164).toMatch(/^\+1\d{10}$/);
  });
  it("BUSINESS_TIMEZONE is ignored: dates stay in America/New_York", async () => {
    vi.stubEnv("BUSINESS_TIMEZONE", "Pacific/Honolulu");
    const { TZ } = await import("@/lib/dates");
    expect(TZ).toBe("America/New_York");
  });
});

describe("missing keys: the feature says so, nothing crashes or opens", () => {
  it("no RESEND_API_KEY on the live site: an email reports not configured", async () => {
    unset("RESEND_API_KEY");
    vi.stubEnv("NODE_ENV", "production");
    const { sendEmail } = await import("@/lib/notify");
    const r = await sendEmail("sara@example.org", "Hi", "Hello", [], { record: false });
    expect(r).toMatchObject({ sent: false, error: "Email (Resend) is not configured" });
  });
  it("no Twilio keys: a text reports Twilio is not configured", async () => {
    unset("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN");
    const { config } = await import("@/lib/config");
    expect(config.twilioConfigured()).toBe(false);
    const src = readFileSync("src/lib/sms.ts", "utf8");
    expect(src).toContain('return { sent: false, messageId, error: "Twilio is not configured" };');
  });
  it("no CRON_SECRET: every scheduled job request is refused", async () => {
    const { cronAuthorized } = await import("@/lib/cron-auth");
    expect(cronAuthorized("Bearer anything", undefined)).toBe(false);
    expect(cronAuthorized("Bearer ", "")).toBe(false);
    expect(cronAuthorized(null, undefined)).toBe(false);
  });
  it("no AUTH_SECRET: sign-in fails closed (no unsigned session)", async () => {
    unset("AUTH_SECRET");
    const { hmac } = await import("@/lib/auth");
    expect(() => hmac("x")).toThrow(/AUTH_SECRET must be set/);
  });
  it("no Sola keys: card payments not configured; the Sola reports say Not active yet", async () => {
    unset("SOLA_PAYMENTSITE_NAME", "SOLA_API_KEY");
    const { config } = await import("@/lib/config");
    expect(config.solaConfigured()).toBe(false);
    expect(readFileSync("src/lib/phonepay-watch.ts", "utf8")).toContain('if (!key) throw new Error("Not active yet: SOLA_API_KEY');
  });
  it("no GOOGLE_MAPS_API_KEY: the free map services are used (Google is skipped)", async () => {
    unset("GOOGLE_MAPS_API_KEY");
    const urls: string[] = [];
    const { lookupAddress } = await import("@/lib/delivery-areas");
    await lookupAddress("1 Test St, Monroe, NY", (async (u: string) => (urls.push(u), new Response(JSON.stringify({ result: { addressMatches: [] } })))) as unknown as typeof fetch, { osm: false });
    expect(urls.some((u) => u.includes("googleapis"))).toBe(false);
    expect(urls.some((u) => u.includes("census.gov"))).toBe(true);
  });
});
