import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* S22 (17:56 list), Admin half: the phone's jumping balloons menu finds each balloon by its name (each key has its own
   recordings). Catalog shows which balloons callers can book by phone, and renaming a phone-menu balloon needs a tick.
   Simulated call: a balloon outside the 12 names is not read; a refused rename keeps key 1 working. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAs22", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  redirects: [] as string[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  redirect: (u: string) => {
    h.redirects.push(decodeURIComponent(u));
    throw new Error("NEXT_REDIRECT");
  },
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { saveProductAction } from "@/app/admin/(app)/catalog/actions";

const call = (action: string, body: Record<string, string> = {}, query = "") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550199" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]);

let cat = 0;
const ids: Record<string, number> = {};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  cat = b.id;
  const { BALLOON_MENU } = await import("@/lib/ivr/balloon-menu");
  for (const [i, x] of [...BALLOON_MENU.map((m) => m.name), "Rainbow Castle"].entries()) {
    const [p] = await db.insert(schema.products).values({ categoryId: b.id, name: x, priceCents: 15000, quantity: 1, active: true, sortOrder: i + 1 }).returning();
    ids[x] = p.id;
  }
});

const form = (id: number, name: string, tick = false) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ id: String(id), name, price: "150.00", quantity: "1", categoryId: String(cat), active: "on" })) f.set(k, v);
  if (tick) f.set("phoneMenuOk", "on");
  return f;
};

describe("S22: balloons on the phone menu", () => {
  it("simulated call: the 12 menu balloons are read, and a balloon outside the 12 names is key 13 (Catalog shows that key)", async () => {
    // Hotline item 47 (Abraham, Dec 2, 2026): a balloon outside the 12 names is read on the live line too, as key 13, by
    // the hotline voice in the same words ("For the Rainbow, press 13."); the 12 keep their recordings and keys
    const was = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    let lines: string[];
    try {
      lines = said(await call("balloons", {}, `c=${cat}`));
    } finally {
      if (was === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = was;
    }
    expect(lines.join(" ")).toMatch(/Rainbow.*press 13\./);
    expect(lines).toHaveLength(1 + 12 * 3 + 1 + 2);
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    // Hotline item 47: Catalog shows each balloon's real key from the same list the phone reads, not "Not on the phone"
    expect(page).not.toContain("data-balloon-not-on-phone");
    expect(page).toContain("balloonSlots(st as unknown as Record<string, unknown>, await balloonCategoryProducts())");
    expect(page).toContain("data-balloon-key");
    expect(page).toContain("data-balloon-off");
    const { balloonSlots } = await import("@/lib/ivr/balloon-menu");
    const { balloonCategoryProducts } = await import("@/lib/balloon-admin");
    const slots = balloonSlots({}, await balloonCategoryProducts());
    expect(slots.find((x) => x.name === "Rainbow Castle")?.key).toBe("13"); // the key the call above read
  });
  it("renaming a phone-menu balloon is refused without the tick, and key 1 still books it on a call", async () => {
    await expect(saveProductAction(form(ids["Soft Hop"], "Soft Hop Deluxe"))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirects.at(-1)).toMatch(/Not saved\. "Soft Hop" is key 1 on the phone/);
    expect((await db.select().from(schema.products).where(eq(schema.products.id, ids["Soft Hop"])))[0].name).toBe("Soft Hop");
    expect(redirect(await call("balloon-pick", {}, `c=${cat}&k=1`))).toBe(`balloon?p=${ids["Soft Hop"]}`);
  });
  it("with the tick it is renamed (the Owner was told it leaves the phone menu); other edits never need it", async () => {
    await expect(saveProductAction(form(ids["Blue Bounce"], "Blue Bounce"))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirects.at(-1)).not.toMatch(/Not saved/);
    await expect(saveProductAction(form(ids["Soft Hop"], "Soft Hop Deluxe", true))).rejects.toThrow("NEXT_REDIRECT");
    expect((await db.select().from(schema.products).where(eq(schema.products.id, ids["Soft Hop"])))[0].name).toBe("Soft Hop Deluxe");
  });
});
