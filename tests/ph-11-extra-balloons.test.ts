import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline item 47 (Abraham, Dec 2, 2026): the balloon list on the phone is read from Admin: balloons added, removed,
   reordered or switched off (Catalog and Phone settings) are read on the phone. Today's order and recorded lines stay
   for the 12; a balloon with no recording is said by the hotline voice. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAph11", fromNumber: "+18455551111", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { BALLOON_MENU } from "@/lib/ivr/balloon-menu";
import { eq } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAph11", ...body }, callSid: "CAph11", from: "+18455551111" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
/** every balloon on, in the given order of item numbers */

let c = 0;
const ids: Record<string, number> = {};
const NUMS = BALLOON_MENU.map((b) => b.number);
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "jumping balloons", sortOrder: 1, active: true }).returning();
  c = cat.id;
  let i = 0;
  for (const b of BALLOON_MENU) {
    const [p] = await db.insert(schema.products).values({ categoryId: c, name: b.name, priceCents: 20000, quantity: 1, sortOrder: ++i, active: true }).returning();
    ids[b.number] = p.id;
  }
  // two balloons added in Catalog (no recordings)
  for (const name of ["Splash Castle", "Tiny Tots"]) {
    const [p] = await db.insert(schema.products).values({ categoryId: c, name, priceCents: 15000, quantity: 1, sortOrder: ++i, active: true }).returning();
    ids[name] = p.id;
  }
});
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
import { saveSetting } from "@/lib/settings";
import { beforeEach } from "vitest";

/* PH-11 (Dec 2, 2026): balloons added past the 12 recorded ones. Admin "extraBalloonsMode", default "list" (item 47). */
const mode = (m: string) => saveSetting("extraBalloonsMode" as never, m as never);
beforeEach(async () => {
  (globalThis as { __ov?: object }).__ov = {};
  await mode("list");
});

describe("PH-11: extra balloons on the phone", () => {
  it("list (today): read as key 13 and 14; picking 14 goes to the date", async () => {
    const xml = await call("balloons", {}, `c=${c}`);
    expect(said(xml)).toContain("For the Tiny Tots, press 14.");
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=14`))).toBe(`date?p=${ids["Tiny Tots"]}`);
  });
  it("off: not read, and key 13 is not a choice; the 12 are unchanged", async () => {
    await mode("off");
    const xml = await call("balloons", {}, `c=${c}`);
    expect(said(xml)).not.toContain("Splash Castle");
    const r = await call("balloon-pick", {}, `c=${c}&k=13`);
    expect(redirect(r)).toBe(`balloons?c=${c}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=12`))).toBe(`balloon?p=${ids["7212"]}`);
  });
  it("free_list: only in the list free on the chosen date", async () => {
    await mode("free_list");
    expect(said(await call("balloons", {}, `c=${c}`))).not.toContain("Splash Castle");
    expect(said(await call("balloons", {}, `c=${c}&f=2027-03-10`))).toContain("For the Splash Castle, press 13.");
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=13&f=2027-03-10`))).toBe(`date?p=${ids["Splash Castle"]}`);
  });
  it("describe: the short screen once its words are approved (the date until then)", async () => {
    await mode("describe");
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=14`))).toBe(`date?p=${ids["Tiny Tots"]}`);
    (globalThis as { __ov?: object }).__ov = { balloon_extra_info: { text: "You chose the {item}. To book it, press 1. To go back to the balloons, press star.", approvedAt: new Date() } };
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=14`))).toBe(`balloon-extra-info?p=${ids["Tiny Tots"]}&c=${c}`);
    const info = await call("balloon-extra-info", {}, `p=${ids["Tiny Tots"]}&c=${c}`);
    expect(said(info)).toBe("You chose the Tiny Tots. To book it, press 1. To go back to the balloons, press star.");
    expect(redirect(await call("balloon-extra-choice", { Digits: "1" }, `p=${ids["Tiny Tots"]}&c=${c}`))).toBe(`date?p=${ids["Tiny Tots"]}`);
    expect(redirect(await call("balloon-extra-choice", { Digits: "*" }, `p=${ids["Tiny Tots"]}&c=${c}`))).toBe(`balloons?c=${c}`);
    expect(redirect(await call("balloon-extra-choice", { Digits: "5" }, `p=${ids["Tiny Tots"]}&c=${c}`))).toBe(`balloon-extra-info?p=${ids["Tiny Tots"]}&c=${c}`);
  });
});
