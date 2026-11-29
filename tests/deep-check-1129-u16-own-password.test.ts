import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 29, 2026 05:58 U16: changing your own password signs out your other devices; this one stays signed in. */
const h = vi.hoisted(() => ({ emails: [] as { text: string }[], cookies: new Map<string, string>(), sms: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }),
  cookies: async () => ({ set: (k: string, v: string) => h.cookies.set(k, v), get: (k: string) => (h.cookies.has(k) ? { value: h.cookies.get(k) } : undefined), delete: (k: string) => h.cookies.delete(k) }),
}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/notify", () => ({
  sendEmail: async (_to: string, _s: string, text: string) => (h.emails.push({ text }), { sent: true }),
  sendSms: async (to: string) => (h.sms.push(to), { sent: true }),
}));


import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { currentStaff, hashPassword, passwordLogin, setOwnPassword } from "@/lib/auth";
void readFileSync;

const PW = "correct horse battery";
beforeAll(async () => {
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18457770101", role: "secretary", active: true, passwordHash: await hashPassword(PW) });
});
afterEach(() => void 0);

describe("U16: own password change", () => {
  it("the other device is signed out, this one is not", async () => {
    expect((await passwordLogin("(845) 777-0101", PW, false)).ok).toBe(true); // the other device
    h.cookies.clear();
    expect((await passwordLogin("(845) 777-0101", PW, false)).ok).toBe(true); // this device
    const me = (await currentStaff())!;
    expect((await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.userId, me.userId!)))).toHaveLength(2);
    expect((await setOwnPassword(PW, "a brand new long password")).ok).toBe(true);
    const left = await db.select().from(schema.adminSessions).where(eq(schema.adminSessions.userId, me.userId!));
    expect(left.map((s) => s.id)).toEqual([me.sessionId]);
    expect((await currentStaff())?.userId).toBe(me.userId);
  });
});
