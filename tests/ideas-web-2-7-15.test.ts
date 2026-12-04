import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham's ideas list (Dec 4, 2026), Website #2 party packages and build-your-own price, #7 request a price, #15 check
   my order (needs Abraham's approval). Every switch Off; draft words on previews only. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as W from "@/lib/web-ideas-3";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";
import { titleCase } from "@/lib/title-case";
import { orderNumber } from "@/lib/order-number";

const PREVIEW = { VERCEL_ENV: "preview" };
const LIVE = { VERCEL_ENV: "production" };
let orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550144", name: "Test" }).returning();
  const [o] = await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", status: "CONFIRMED" } as never).returning();
  orderId = o.id;
});

describe("ideas list: #2 #7 #15", () => {
  it("every switch Off; nothing shows", () => {
    for (const k of ["sitePackagesPageOn", "siteBundleBuilderOn", "siteQuoteFormOn", "siteOrderLookupOn"]) expect(SETTING_DEFAULTS[k as keyof typeof SETTING_DEFAULTS], k).toBe(false);
    expect(W.packageWords({}, PREVIEW)).toBeNull();
    expect(W.builderOn({ siteBundleBuilderOn: true })).toBe(false); // needs the page on too
    expect(W.quoteWords({}, PREVIEW)).toBeNull();
    expect(W.lookupWords({}, PREVIEW)).toBeNull();
  });

  it("draft words on previews only; labels in Title Case; no contractions or ALL CAPS", () => {
    expect(W.packageWords({ sitePackagesPageOn: true }, PREVIEW)).toEqual(W.DRAFT_PACKAGE_WORDS);
    expect(W.packageWords({ sitePackagesPageOn: true }, LIVE)).toBeNull();
    expect(W.quoteWords({ siteQuoteFormOn: true }, LIVE)).toBeNull();
    expect(W.lookupWords({ siteOrderLookupOn: true }, LIVE)).toBeNull();
    const labels = { ...W.DRAFT_PACKAGE_WORDS, ...W.DRAFT_QUOTE_WORDS, ...W.DRAFT_LOOKUP_WORDS };
    for (const [k, v] of Object.entries(labels)) {
      if (!/[.!?]$/.test(v) && !v.includes("{")) expect(v, k).toBe(titleCase(v));
      expect(v, k).not.toMatch(/n't|'re|'ll|Oops|\b[A-Z]{3,}\b|Middletown/);
    }
    expect(W.checkQuoteWords("intro: We serve Middletown")).toMatch(/never shown/);
  });

  it("#2 build your own: the best rule, percent or dollars, never below zero", () => {
    const rules = W.parseBundleRules("3 | 10%\n4 | $50\n1 | 90%\nbad");
    expect(rules).toEqual([{ min: 3, percent: 10 }, { min: 4, cents: 5000 }]);
    expect(W.bundlePrice(30000, 2, rules)).toEqual({ price: 30000, off: 0 });
    expect(W.bundlePrice(30000, 3, rules)).toEqual({ price: 27000, off: 3000 });
    expect(W.bundlePrice(30000, 4, rules)).toEqual({ price: 25000, off: 5000 });
    expect(W.bundlePrice(3000, 4, rules)).toEqual({ price: 0, off: 3000 });
    expect(W.checkBundleRules("3 | 10%")).toBeNull();
    expect(W.checkBundleRules("3 | 80%")).toMatch(/up to 50%/);
  });

  it("#7 the request reads clearly for staff, within the inquiry's 2,000 characters", () => {
    expect(W.quoteMessage(["Castle"], "120", "$2,000", "Need it by noon")).toBe("Quote request from the website.\nGuests: 120\nBudget: $2,000\n\nNeed it by noon");
    expect(W.quoteMessage([], "", "", "x".repeat(3000)).length).toBe(2000);
    const act = readFileSync("src/app/quote/actions.ts", "utf8");
    expect(act).toMatch(/submitInquiry\(\s*"contact"/); // the same checks, limits and alerts as the contact form
    expect(act).toMatch(/if \(!W\.quoteWords\(s\)\) redirect/);
  });

  it("#15 the right number and phone show status and date only; a wrong pair says not found; tries limited", async () => {
    const num = orderNumber(orderId);
    expect(await W.lookupOrder(num, "(845) 555-0144")).toEqual({ status: "booked", eventDate: "2026-12-06" });
    expect(await W.lookupOrder(num, "(845) 555-0199")).toBeNull();
    expect(await W.lookupOrder(String(Number(num) + 50), "(845) 555-0144")).toBeNull();
    expect(await W.lookupOrder("abc", "x")).toBeNull();
    await db.insert(schema.deliveryEvents).values({ orderId, stop: "delivery", stage: "out_for_delivery", note: null, userId: null } as never);
    expect((await W.lookupOrder(num, "8455550144"))?.status).toBe("onWay");
    expect(W.customerStatus("HOLD", false)).toBeNull();
    expect(W.customerStatus("PICKED_UP", false)).toBe("pickedUp");
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) expect(W.lookupAllowed("203.0.113.9", t0)).toBe(true);
    expect(W.lookupAllowed("203.0.113.9", t0)).toBe(false);
    expect(W.lookupAllowed("203.0.113.9", t0 + 3600_001)).toBe(true);
  });

  it("the pages: fixed titles, one H1, no uppercase styling; the order check is never indexed", () => {
    for (const f of ["src/app/packages/page.tsx", "src/app/quote/page.tsx", "src/app/order-status/page.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/<h1/g), f).toHaveLength(1);
      expect(src, f).not.toMatch(/uppercase|Middletown/);
      expect(Object.values(FIXED_PAGE_TITLES)).toContain(/title: "([^"]+)"/.exec(src)![1]);
    }
    expect(readFileSync("src/app/order-status/page.tsx", "utf8")).toMatch(/robots: \{ index: false, follow: false \}/);
  });
});
