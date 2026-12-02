import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z14: a homepage sign-up's consent record names the homepage, not /text-alerts. Z31: a number
   like 000-555-1234 is refused with the existing line (no consent row, no customer, no text). */
const h = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.31", "user-agent": "UA" }) }));
vi.mock("@/lib/sms", async (orig) => ({ ...(await orig<typeof import("@/lib/sms")>()), sendMessage: async (m: { to: string }) => (h.texts.push(m.to), { sent: true }) }));
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
process.env.PUBLIC_BASE_URL = "https://hupup.example";
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe("Z14 / Z31", () => {
  it("Z14: homepage sign-up's consent record page is the homepage", async () => {
    expect((await signUpWithCode(form({ phone: "845-555-0141", marketing: "on", source: "/" }), h.texts)).ok).toBe(true);
    const rows = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455550141"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => (r as { pageUrl?: string | null }).pageUrl?.endsWith(".example/"))).toBe(true);
  });
  it("Z14: /text-alerts sign-up still names /text-alerts, and any other source value is ignored", async () => {
    await signUpWithCode(form({ phone: "845-555-0142", marketing: "on", source: "https://evil.example" }), h.texts);
    const rows = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455550142"));
    expect(rows.every((r) => (r as { pageUrl?: string | null }).pageUrl?.endsWith("/text-alerts"))).toBe(true);
  });
  it("Z31: 000-555-1234 and 111-555-1234 are refused", async () => {
    for (const p of ["000-555-1234", "111-555-1234", "845-055-1234"]) expect((await signUpWithCode(form({ phone: p, marketing: "on" }), h.texts)).error).toBe("Please enter a valid 10-digit US or Canadian mobile number.");
    expect(h.texts.filter((t) => /^\+1[01]/.test(t) || t === "+18450551234")).toHaveLength(0);
  });
});
