import { beforeAll, describe, expect, it, vi } from "vitest";

/* W1 (Abraham, Dec 4, 2026): the delivery-day on-the-way link and page. Switch deliveryOnTheWayText, Off (today: the
   on-the-way text has no link). Draft page words on previews only; the live site waits for the Owner's own words. The
   link is signed, expires, and stops showing the driver once the order is delivered. In-memory database; nothing sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sent: [] as Record<string, unknown>[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/message-templates", async (orig) => ({
  ...(await orig<typeof import("@/lib/message-templates")>()),
  loadTemplates: async () => ({ off: [], custom: [{ id: "c1", text: "Hup Up Attractions: your driver is on the way, {window}. Follow here: {link}", use: "other" }] }),
}));
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  restNow: () => false,
  sendMessage: async (p: Record<string, unknown>) => {
    h.sent.push(p);
    return { sent: true };
  },
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { DRAFT_TRACK_WORDS, TRACK_HOURS, checkTrackWords, trackLink, trackState, trackWords, verifyTrack, withTrackLink } from "@/lib/delivery-track";
import { sendOnTheWayText } from "@/lib/on-the-way-text";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";

const ownWords = Object.entries(DRAFT_TRACK_WORDS).map(([k, v]) => `${k}: ${v}`).join("\n");
let orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550141", name: "Test" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", status: "CONFIRMED", deliveryTime: "between 9 and 11 AM" } as never).returning();
  orderId = o.id;
});

const parts = (link: string) => {
  const u = new URL(link);
  return { id: Number(u.pathname.split("/").pop()), e: u.searchParams.get("e"), s: u.searchParams.get("s") };
};

describe("W1: on-the-way link and page", () => {
  it("Off to start, as today; the location map is a separate switch, also Off", () => {
    expect(SETTING_DEFAULTS.deliveryOnTheWayText).toBe(false);
    expect(SETTING_DEFAULTS.deliveryTrackLocationOn).toBe(false);
    expect(SETTING_DEFAULTS.deliveryTrackWords).toBe("");
    expect(trackWords({})).toBeNull();
  });

  it("draft words on previews only; the live site needs every line from the Owner", () => {
    expect(trackWords({ deliveryOnTheWayText: true }, { VERCEL_ENV: "preview" })).toEqual(DRAFT_TRACK_WORDS);
    expect(trackWords({ deliveryOnTheWayText: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(trackWords({ deliveryOnTheWayText: true, deliveryTrackWords: "heading: Hi" }, { VERCEL_ENV: "production" })).toBeNull();
    expect(trackWords({ deliveryOnTheWayText: true, deliveryTrackWords: ownWords.replace("Your Delivery", "On Its Way") }, { VERCEL_ENV: "production" })?.heading).toBe("On Its Way");
    expect(checkTrackWords(ownWords)).toBeNull();
    expect(checkTrackWords("colour: x")).toMatch(/Names:/);
    expect(checkTrackWords("heading: <b>x</b>")).toMatch(/plain words/);
  });

  it("the link is signed, refuses changes, and expires after 18 hours", () => {
    const now = Date.parse("2026-12-06T13:00:00Z");
    const p = parts(trackLink(orderId, now));
    expect(p.id).toBe(orderId);
    expect(verifyTrack(orderId, p.e, p.s, now)).toBe(true);
    expect(verifyTrack(orderId + 1, p.e, p.s, now)).toBe(false); // another order
    expect(verifyTrack(orderId, String(Number(p.e) + 3600), p.s, now)).toBe(false); // longer time
    expect(verifyTrack(orderId, p.e, "0".repeat(32), now)).toBe(false);
    expect(verifyTrack(orderId, p.e, p.s, now + TRACK_HOURS * 3600_000 + 1000)).toBe(false);
  });

  it("the page shows the driver only while out for delivery; delivered or cancelled ends it", () => {
    expect(trackState({ status: "CONFIRMED", deliveryTime: "between 9 and 11 AM" }, true)).toEqual({ kind: "onWay", eta: "between 9 and 11 AM" });
    expect(trackState({ status: "CONFIRMED", deliveryTime: "" }, true)).toEqual({ kind: "onWay", eta: null });
    expect(trackState({ status: "CONFIRMED" }, false)).toEqual({ kind: "expired" });
    expect(trackState({ status: "DELIVERED" }, true)).toEqual({ kind: "delivered" });
    expect(trackState({ status: "PICKED_UP" }, false)).toEqual({ kind: "delivered" });
    expect(trackState({ status: "CANCELLED" }, true)).toEqual({ kind: "expired" });
    expect(trackState(null, true)).toEqual({ kind: "expired" });
  });

  it("the on-the-way text: Off takes {link} out; On adds the private link", async () => {
    expect(withTrackLink("On the way. Follow here: {link}", null)).toBe("On the way. Follow here:");
    h.s = { onTheWayAutoTemplate: "custom.c1" };
    const o = { id: orderId, deliveryTime: "between 9 and 11 AM", customerId: null };
    expect(await sendOnTheWayText(o, "+18455550141", new Date("2026-12-06T13:00:00Z"))).toBe("sent");
    expect(String(h.sent[0].body)).not.toMatch(/\{link\}|\/track\//);
    expect(h.sent[0].kind).toBe("transactional");
    h.sent.length = 0;
    h.s = { onTheWayAutoTemplate: "custom.c1", deliveryOnTheWayText: true };
    const o2 = { ...o, id: orderId + 1000 }; // the text goes once per order: another order id
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await sendOnTheWayText(o2, "+18455550141", new Date("2026-12-06T13:00:00Z"))).toBe("sent");
    expect(String(h.sent[0].body)).toMatch(new RegExp(`/track/${orderId + 1000}\\?e=\\d+&s=[0-9a-f]{32}$`));
    vi.unstubAllEnvs();
  });

  it("the page: Off or a wrong link shows not found; on the way shows the delivery time; never indexed", async () => {
    const { default: Page, metadata } = await import("@/app/track/[order]/page");
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(Object.values(FIXED_PAGE_TITLES)).toContain(metadata.title);
    const { renderToStaticMarkup } = await import("react-dom/server");
    const link = parts(trackLink(orderId));
    const view = async () => renderToStaticMarkup(await Page({ params: Promise.resolve({ order: String(orderId) }), searchParams: Promise.resolve({ e: link.e!, s: link.s! }) }));
    h.s = {};
    await expect(view()).rejects.toThrow("NOT_FOUND");
    h.s = { deliveryOnTheWayText: true };
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await view()).toMatch(/data-track="expired"[\s\S]*\(845\) 777-7585/); // not out for delivery yet
    await db.insert(schema.deliveryEvents).values({ orderId, stop: "delivery", stage: "out_for_delivery", note: null, userId: null } as never);
    const html = await view();
    expect(html).toContain('data-track="onWay"');
    expect(html).toContain("Expected arrival: between 9 and 11 AM");
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("data-track-map"); // location switch Off: no map
    // the live location (deliveryTrackLocationOn): saved at most every 20 seconds, only while on the way; the page links
    // the free map only for a point from the last 15 minutes
    const t = await import("@/lib/delivery-track");
    const now = new Date();
    expect(await t.saveDriverLocation(orderId, 1, 41.34, -74.17, 8, h.s, now)).toBe("off");
    h.s = { deliveryOnTheWayText: true, deliveryTrackLocationOn: true };
    expect(await t.saveDriverLocation(orderId, 1, 91, -74.17, 8, h.s, now)).toBe("bad");
    expect(await t.saveDriverLocation(orderId + 999, 1, 41.34, -74.17, 8, h.s, now)).toBe("not_on_the_way");
    expect(await t.saveDriverLocation(orderId, 1, 41.341234567, -74.17, 8, h.s, now)).toBe("saved");
    expect(await t.saveDriverLocation(orderId, 1, 41.35, -74.17, 8, h.s, new Date(now.getTime() + 5000))).toBe("too_soon");
    expect(await t.lastDriverLocation(orderId, now)).toMatchObject({ lat: 41.341235, lng: -74.17 });
    expect(await t.lastDriverLocation(orderId, new Date(now.getTime() + 16 * 60_000))).toBeNull();
    expect(await view()).toContain('href="https://www.openstreetmap.org/?mlat=41.341235&amp;mlon=-74.17#map=15/41.341235/-74.17"');
    vi.unstubAllEnvs();
    // the driver's button is on the Deliveries screen only behind both switches and only while Out for Delivery
    const del = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(del).toMatch(/shareLocOn && stop === "delivery" && !done && stages\.get\(`\$\{o\.id\}-\$\{stop\}`\)\?\.stage === "out_for_delivery" && <ShareLocation/);
    // the source never shows Middletown and uses no uppercase styling
    const src = readFileSync("src/app/track/[order]/page.tsx", "utf8");
    expect(src).not.toMatch(/Middletown|uppercase/);
  });
});
