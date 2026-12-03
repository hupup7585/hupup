import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decided items, website section (Hark for Abraham, Dec 2, 2026, 10:57 PM ET): each decision stays as set (on, the
 * default); every listed alternative is an Admin option, default off, built and tested here. (Each option's choices
 * showing and saving in Admin: tests/deep-check-options.test.ts.)
 */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/app/fonts", () => ({ inter: { variable: "" }, poppins: { variable: "" } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.150", "user-agent": "UA" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string }) => (h.texts.push({ to: m.to, body: m.body }), { sent: true }),
}));
vi.mock("@/lib/catalog-pdf", async (orig) => ({
  ...(await orig<typeof import("@/lib/catalog-pdf")>()),
  currentCatalog: async () => ({ id: 7, complete: true, fileName: "catalog.pdf" }),
  catalogPdfBytes: async () => Buffer.from("%PDF-1.4"),
}));

import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, getSettings, saveSetting } from "@/lib/settings";
import * as D from "@/lib/decided-alternatives";
import { websiteCheckoutWindow } from "@/lib/website-checkout-window";
import { sunsetOn } from "@/lib/jewish-calendar";
import { onlineBookingQuote } from "@/lib/online-booking";
import { checkSitePhotos, sitePhotos } from "@/lib/logo-upload";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const S = SETTING_DEFAULTS as unknown as Record<string, unknown>;
const set = async (k: string, v: unknown) => saveSetting(k as never, v as never);
const home = async () => renderToStaticMarkup(await (await import("@/app/page")).default());
const PHOTO = "/api/catalog-photo/catalog/photos/0b6f2e1a-1111-4c2d-9e3f-123456789abc.jpg";

describe("defaults keep every decision", () => {
  it("nothing added, nothing changed", () => {
    expect(D.decidedCss(D.decidedLook(S))).toBe("");
    expect(D.townsShown(["Monroe"], S)).toEqual(["Monroe"]);
    expect(D.hoursShown(["Sunday: 9", "Friday: 11"], S)).toEqual(["Sunday: 9", "Friday: 11"]);
    expect(D.csHidden(S)).toBe(false);
    expect(D.mutzeLine(S)).toBeNull();
    expect(D.greyLineFor("home", S, "Message and data rates may apply.")).toBe("Message and data rates may apply.");
    expect(D.samplePhoneOn(S)).toBe(true);
    expect(D.catalogLineMode(S)).toBe("mailto");
    expect(D.errorWords(S)).toEqual({ heading: null, text: null });
    expect(D.closeEarlyMinutes(S)).toBe(0);
    expect(D.catalogOldLinkMode(S)).toBe("current");
    expect(D.confirmEveryJoin(S)).toBe(false);
    expect(D.pickupOptions(S).on).toBe(false);
    expect(S.sitePhotosOn).toBe(false);
  });
  it("the home page as today: no Middletown, the catalog email line, no photos, one H1", async () => {
    const html = await home();
    expect(html).not.toMatch(/Middletown/);
    expect(html).toContain("data-catalog-line");
    expect(html).not.toContain("data-site-photos");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});

describe("each alternative", () => {
  it("W2/W3/W8/W11 looks: icon weight, logo size, menu, towns list, catalog card", () => {
    const css = D.decidedCss(D.decidedLook({ siteIconStyle: "bold", siteLogoSizePct: "120", siteNavLayout: "left", siteAreaLayout: "list", siteCatalogPreset: "bright" }));
    expect(css).toContain("stroke-width:2.75");
    expect(css).toContain("zoom:1.20");
    expect(css).toContain("justify-content:flex-start");
    expect(css).toContain("[data-town-grid]");
    expect(css).toContain("#FFF6CC");
    expect(D.decidedCss(D.decidedLook({ siteIconStyle: "thin", siteCatalogPreset: "compact" }))).toMatch(/stroke-width:1.5[^]*padding:1rem/);
    expect(D.decidedLook({ siteLogoSizePct: "500" }).logoPct).toBe(100); // out of range = today
  });
  it("W9 hours: hide lines by name; the Mutze Shabbos line in winter and summer", () => {
    expect(D.hoursShown(["Sunday: 9 AM", "Friday: 11 AM"], { siteHoursHidden: "sunday" })).toEqual(["Friday: 11 AM"]);
    expect(D.csHidden({ siteHoursHidden: "Customer Service" })).toBe(true);
    expect(D.mutzeLine({ siteMotzeiLineOn: true, hoursMotzeiCloseWinter: "23:00", hoursMotzeiCloseSummer: "00:00" }, new Date("2026-12-12T23:00:00Z"))).toBe("Mutze Shabbos: 2 hours after Shabbos - 11:00 PM");
    expect(D.mutzeLine({ siteMotzeiLineOn: true, hoursMotzeiCloseWinter: "23:00", hoursMotzeiCloseSummer: "00:00" }, new Date("2027-06-12T23:00:00Z"))).toBe("Mutze Shabbos: 2 hours after Shabbos - 12:00 AM");
  });
  it("W16 long grey line per place; W17 sample off; W29 form only; W13 own words", () => {
    expect(D.greyLineFor("pay", { greyLinePay: "long" }, "x")).toBe(D.LONG_GREY_LINE);
    expect(D.greyLineFor("home", { greyLinePay: "long" }, "x")).toBe("x");
    expect(D.samplePhoneOn({ siteSamplePhoneOn: false })).toBe(false);
    expect(D.catalogLineMode({ siteCatalogLineMode: "form" })).toBe("form");
    expect(D.errorWords({ siteErrorHeadingOwn: " Oops " })).toEqual({ heading: "Oops", text: null });
  });
  it("W2 photos: only our own uploads with words", () => {
    expect(sitePhotos({ sitePhotos: `${PHOTO} | A castle\nhttps://evil.example/x.jpg | bad\n${PHOTO}` })).toEqual([{ url: PHOTO, alt: "A castle" }]);
    expect(checkSitePhotos(`${PHOTO} | A castle`)).toBeNull();
    expect(checkSitePhotos(`${PHOTO}`)).toMatch(/words/);
    expect(checkSitePhotos("https://x.example/a.jpg | x")).toMatch(/Upload Photo/);
  });
  it("on the home page: Middletown, form-only catalog, photos, long grey line, no sample number (one H1)", async () => {
    await set("siteShowMiddletown", true);
    await set("siteCatalogLineMode", "form");
    await set("sitePhotosOn", true);
    await set("sitePhotos", `${PHOTO} | A castle bounce house`);
    await set("greyLineHome", "long");
    await set("siteSamplePhoneOn", false);
    await set("siteIconStyle", "bold");
    const html = await home();
    expect(html).toContain("Middletown");
    expect(html).toContain('alt="A castle bounce house"');
    expect(html).toContain("stroke-width:2.75");
    expect(html.match(/<h1/g)).toHaveLength(1);
    for (const [k, v] of [["siteShowMiddletown", false], ["siteCatalogLineMode", "mailto"], ["sitePhotosOn", false], ["sitePhotos", ""], ["greyLineHome", "short"], ["siteSamplePhoneOn", true], ["siteIconStyle", "regular"]] as const) await set(k, v);
  });
  it("W13: the page-not-found page with own words; Abraham's words otherwise", async () => {
    const NotFound = (await import("@/app/not-found")).default;
    expect(renderToStaticMarkup(await NotFound())).not.toContain("data-error-own");
    await set("siteErrorHeadingOwn", "This page moved");
    await set("siteErrorTextOwn", "Please call us at");
    const html = renderToStaticMarkup(await NotFound());
    expect(html).toContain("This page moved");
    expect(html).toContain("data-error-own");
    await set("siteErrorHeadingOwn", "");
    await set("siteErrorTextOwn", "");
  });
  it("W26: the website checkout closes the chosen minutes before shkiah (0 = at shkiah)", async () => {
    const s = (await getSettings()) as never;
    const shkiah = sunsetOn("2026-12-04", s); // Erev Shabbos
    const before = new Date(shkiah.getTime() - 30 * 60_000);
    expect(websiteCheckoutWindow(before, s).closed).toBe(false);
    expect(websiteCheckoutWindow(before, { ...(s as object), websiteCloseEarlyMinutes: "45" } as never).closed).toBe(true);
    expect(websiteCheckoutWindow(new Date(shkiah.getTime() - 60 * 60_000), { ...(s as object), websiteCloseEarlyMinutes: "45" } as never).closed).toBe(false);
  });
  it("W23: an old catalog link opens the current catalog (today) or shows the notice with the new link", async () => {
    const { GET } = await import("@/app/catalog/[file]/route");
    const call = (file: string) => GET(new Request("https://hupup.example/catalog/" + file), { params: Promise.resolve({ file }) });
    expect((await call("3.pdf")).headers.get("content-type")).toBe("application/pdf");
    await set("catalogOldLinkMode", "notice");
    const r = await call("3.pdf");
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(await r.text()).toContain('href="/catalog/7.pdf"');
    expect((await call("7.pdf")).headers.get("content-type")).toBe("application/pdf"); // the current link still opens it
    await set("catalogOldLinkMode", "current");
  });
});

describe("W25 pickup (Owner's online booking preview)", () => {
  let castle = 0;
  beforeAll(async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Pickup Test", spokenName: "Pickup Test", ivrDigit: 3, sortOrder: 9, active: true }).returning();
    castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Pickup Castle", priceCents: 20000, quantity: 1, active: true, sortOrder: 1 }).returning())[0].id;
  });
  it("off: no pickup; on with an address: no delivery charge; delivery-only items refused", async () => {
    const DAY = "2027-01-12";
    expect((await onlineBookingQuote({ date: DAY, items: { [castle]: 1 }, address: "", phone: "", pickup: true })).pickup).toMatchObject({ ok: false });
    await set("sitePickupOn", true);
    await set("sitePickupAddress", "1 Main St, Monroe, NY 10950");
    const r = await onlineBookingQuote({ date: DAY, items: { [castle]: 1 }, address: "", phone: "", pickup: true });
    expect(r.pickup).toMatchObject({ ok: true });
    expect(r.quote?.deliveryCents).toBe(0);
    expect(r.quote?.totalCents).toBe((r.quote?.subtotalCents ?? 0) + (r.quote?.taxCents ?? 0));
    await set("sitePickupOffItems", String(castle));
    expect((await onlineBookingQuote({ date: DAY, items: { [castle]: 1 }, address: "", phone: "", pickup: true })).pickup).toMatchObject({ ok: false, blocked: [castle] });
    await set("sitePickupOn", false);
  });
});

describe("W20 confirmation on every re-join", () => {
  const signUp = async (phone: string) => {
    const { signUpForTexts } = await import("@/app/text-alerts/actions");
    const f = new FormData();
    f.set("phone", phone);
    f.set("marketing", "on");
    return signUpForTexts({}, f);
  };
  const live = () => Object.assign(process.env, { VERCEL_ENV: "production", TWILIO_MESSAGING_SERVICE_SID: "MG-test", PUBLIC_BASE_URL: "https://hupup.example", AUTH_SECRET: "test-secret-for-decided-0123456789" });
  const rejoin = async (phone: string) => db.update(schema.customers).set({ marketingOptIn: false }).where(eq(schema.customers.phone, phone));
  it("off (Abraham's decision): only the first time ever; on: every re-join", async () => {
    const { WEBSITE_PROMO_SIGNED_UP_SMS } = await import("@/lib/sms-consent-copy");
    const count = (to: string) => h.texts.filter((t) => t.to === to && t.body === WEBSITE_PROMO_SIGNED_UP_SMS).length;
    live();
    await signUp("845-555-3501");
    await rejoin("+18455553501");
    await signUp("845-555-3501");
    expect(count("+18455553501")).toBe(1);
    await set("signupConfirmEveryJoin", true);
    await signUp("845-555-3502");
    await rejoin("+18455553502");
    await signUp("845-555-3502");
    expect(count("+18455553502")).toBe(2);
    await set("signupConfirmEveryJoin", false);
  });
});
