import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham, Nov 19, 2026: box 153 (jumping balloons menu), box 154, box 155 (preview), box 156 (discount), info@ texts. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAn19", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550199" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));


let cat = 0;
const ids: Record<string, number> = {};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  cat = b.id;
  const { BALLOON_MENU } = await import("@/lib/ivr/balloon-menu");
  for (const [i, x] of BALLOON_MENU.entries()) {
    const [p] = await db.insert(schema.products).values({ categoryId: b.id, name: x.name, priceCents: 15000 + i * 1000, quantity: 1, active: true, sortOrder: i + 1, description: "a bright castle with a slide.", dimensions: "15 by 20 by 12 feet" }).returning();
    ids[x.name] = p.id;
  }
});

describe("box 153: the jumping balloons menu (approved Nov 19, 2026)", () => {
  it("Nov 19, 2026 (replaces box 153): the opening, then per balloon the recorded name piece, the last two digits and the key live, the cart line, the star line", async () => {
    expect(redirect(await call("category", {}, `c=${cat}`))).toBe(`balloons?c=${cat}`);
    const lines = said(await call("balloons", {}, `c=${cat}`));
    expect(lines[0]).toBe("Here are our jumping balloons. Please note, our jumping balloons are not for water use.");
    // Nov 22, 2026: three fixed recordings per balloon; Wheel Thrill key 11, Bounce Blast key 12
    expect(lines.slice(1, 4)).toEqual(["For the Soft-Hop,", "item seven two zero one", "press 1."]);
    expect(lines.slice(28, 31)).toEqual(["For the Mega-Mountain,", "item seven two one zero", "press 10."]);
    expect(lines.slice(31, 34)).toEqual(["For the Wheel-Thrill,", "item seven two one one", "press 11."]);
    expect(lines.slice(34, 37)).toEqual(["For the Bounce-Blast,", "item seven two one two", "press 12."]);
    expect(lines.slice(-2)).toEqual(["To go to your shopping cart, press 0.", "To go back, press star."]);
    expect(lines).toHaveLength(1 + 12 * 3 + 2);
    expect(redirect(await call("balloon-key", { Digits: "0" }, `c=${cat}`))).toBe(`cart?c=${cat}`);
  });
  it("the Owner's order of the recordings (Admin, Menu order) is the order they play", async () => {
    const { saveSetting } = await import("@/lib/settings");
    const { setMenuOrder } = await import("@/lib/ivr/menu-order");
    await saveSetting("menuOrders", setMenuOrder("balloons", ["balloons_open", "cart_key", "balloon_items", "book_back"], ""));
    try {
      const lines = said(await call("balloons", {}, `c=${cat}`));
      expect(lines[1]).toBe("To go to your shopping cart, press 0.");
      expect(lines[2]).toBe("For the Soft-Hop,");
    } finally {
      await saveSetting("menuOrders", "");
    }
  });
  it("keys 2 to 9 pick at once; after 1 the line waits 2 seconds for 0, 1 or 2; nothing or pound = Soft Hop", async () => {
    expect(redirect(await call("balloon-key", { Digits: "4" }, `c=${cat}`))).toBe(`balloon-pick?c=${cat}&k=4`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=4`))).toBe(`balloon?p=${ids["Ball Buster"]}`);
    const one = await call("balloon-key", { Digits: "1" }, `c=${cat}`);
    expect(one).toMatch(/<Gather [^>]*numDigits="1"[^>]*timeout="2"[^>]*finishOnKey="#"/);
    expect(one).not.toContain("<Say"); // pound is never announced
    expect(redirect(await call("balloon-key2", { Digits: "0" }, `c=${cat}`))).toBe(`balloon-pick?c=${cat}&k=10`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=10`))).toBe(`balloon?p=${ids["Mega Mountain"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=11`))).toBe(`balloon?p=${ids["Wheel Thrill"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=12`))).toBe(`balloon?p=${ids["Bounce Blast"]}`);
    expect(redirect(await call("balloon-key2", {}, `c=${cat}`))).toBe(`balloon-pick?c=${cat}&k=1`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=1`))).toBe(`balloon?p=${ids["Soft Hop"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=13`))).toBe(`balloons?c=${cat}`);
    expect(redirect(await call("balloon-key", { Digits: "*" }, `c=${cat}`))).toBe("cats"); // the categories menu (box 12a)
  });
});

describe("box 154 and box 155", () => {
  it("box 154: name, item number digit by digit, real price; 1 adds, star goes back to box 153", async () => {
    const p = ids["Blue Bounce"];
    expect(said(await call("balloon", {}, `p=${p}`))).toEqual(["Blue Bounce, item seven two zero three, 170 dollars. To add it to your shopping cart, press 1. For description and dimensions, press 2.", "To go to your shopping cart, press 0.", "To go back, press star."]);
    h.session.data = {};
    expect(redirect(await call("balloon-choice", { Digits: "1" }, `p=${p}`))).toBe(`date?p=${p}`);
    expect(redirect(await call("balloon-choice", { Digits: "*" }, `p=${p}`))).toBe(`balloons?c=${cat}`);
  });
  it("box 155 (Batch 2, Nov 25, 2026): the Catalog description, then the sizes, live and on preview", async () => {
    const p = ids["Blue Bounce"];
    const expected = [
      "A bright castle with a slide. The Blue Bounce measures 15 feet long, 20 feet wide, and 12 feet tall. To add it to your shopping cart, press 1.",
      "To go to your shopping cart, press 0.",
      "To go back, press star.",
    ];
    expect(said(await call("balloon-choice", { Digits: "2" }, `p=${p}`))).toEqual(expected);
    process.env.VERCEL_ENV = "production";
    try {
      expect(said(await call("balloon-choice", { Digits: "2" }, `p=${p}`))).toEqual(expected);
    } finally {
      delete process.env.VERCEL_ENV;
    }
  });
  it("box 155 with no description skips that part; with no sizes skips the sizes sentence", async () => {
    const p = ids["Blue Bounce"];
    const [row] = await db.select().from(schema.products).where(eq(schema.products.id, p));
    try {
      await db.update(schema.products).set({ description: "", spokenDescription: "" }).where(eq(schema.products.id, p));
      expect(said(await call("balloon-choice", { Digits: "2" }, `p=${p}`))[0]).toBe("The Blue Bounce measures 15 feet long, 20 feet wide, and 12 feet tall. To add it to your shopping cart, press 1.");
      await db.update(schema.products).set({ description: row.description, spokenDescription: row.spokenDescription, dimensions: "" }).where(eq(schema.products.id, p));
      expect(said(await call("balloon-choice", { Digits: "2" }, `p=${p}`)).slice(0, 2)).toEqual(["A bright castle with a slide.", "To add it to your shopping cart, press 1."]);
    } finally {
      await db.update(schema.products).set({ description: row.description, spokenDescription: row.spokenDescription, dimensions: row.dimensions }).where(eq(schema.products.id, p));
    }
  });
  it("sizes come from the Dimensions field; balloons never offer a second one", async () => {
    const { balloonSizes, digitWords } = await import("@/lib/ivr/balloon-menu");
    expect(balloonSizes("15' x 20' x 12'")).toEqual({ length: "15", width: "20", height: "12" });
    expect(balloonSizes("15 by 15 feet")).toBeNull();
    expect(digitWords("7210")).toBe("seven two one zero");
    h.session.orderId = null;
    expect(redirect(await call("add", {}, `p=${ids["Soft Hop"]}&d=2026-12-22&q=1`))).toBe("added-menu?o=2026-12-22"); // the ocean balls offer in box 25 (Nov 25, 2026, 14:08)
  });
});

describe("box 156: the Owner's discount is always told before payment (approved Nov 19, 2026)", () => {
  it("the exact line, with the total before and after the discount", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(PROMPTS.box156.text).toBe("The total of your order is {amount}. We are happy to let you know that a discount of {discount} has been applied to your order. Your new total is {newtotal}.");
    const { customerDiscountLine } = await import("@/lib/ivr/flow");
    const s = { salesTaxPercent: "8.125" } as never;
    expect(customerDiscountLine([{ note: "Customer discount: 10% off", discountCents: 2000, zone: "kj", feeCents: 1000, subtotalCents: 18000 }], s)).toEqual({ spoken: "10 percent", beforeCents: 20000 + 1000 + Math.round((21000 * 8.125) / 100) });
    expect(customerDiscountLine([{ note: "Customer discount: $25.00 off", discountCents: 2500, zone: "kj", feeCents: 0, subtotalCents: 17500 }], s)?.spoken).toBe("25 dollars");
    expect(customerDiscountLine([{ note: "4th Sunday free", discountCents: 2000, zone: "kj", feeCents: 0, subtotalCents: 18000 }], s)).toBeNull();
    const { readFileSync } = await import("node:fs");
    // payments audit (Dec 2, 2026): still always told unless the Owner turns box 156 off on the Discounts page (on by default)
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain('if (disc && (settings as { phoneSaysDiscount?: unknown }).phoneSaysDiscount !== false) sp(vr, ctx, "box156"');
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("data-pay-discount");
  });
});

describe("info@ texts (Abraham, Nov 19, 2026)", () => {
  it("an HTML-only email is texted as its words, not '(no text)'", async () => {
    const { infoEmailText } = await import("@/lib/inbox");
    const t = infoEmailText({ id: 5, fromName: "Leah", fromAddress: "leah@example.com", subject: "catalog", textBody: null, htmlBody: "<p>Please send the <b>catalog</b>.</p>" });
    expect(t).toContain("Please send the catalog.");
    expect(t).not.toContain("(no text)");
  });
});
