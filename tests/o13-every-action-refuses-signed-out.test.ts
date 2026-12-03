import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/* Phase 1 item O13 (Website-First p9 §13 "enforce permissions on server endpoints and data queries, not merely by
 * hiding buttons"; p10 test 10; Complete Rental System p15, tests 11-12): every Admin server action, called directly
 * with nobody signed in (as a script or a forged request would), refuses and changes nothing in the database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ token: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (who.token && n === "hup_admin" ? { name: n, value: who.token } : undefined), set: () => undefined, delete: () => undefined, getAll: () => [], has: () => false }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.9", "user-agent": "o13" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
  permanentRedirect: (u: string) => { throw new Error(`REDIRECT ${u}`); },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (f: unknown) => f }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => undefined }));

import { db, schema } from "@/lib/db";
import { currentStaff, hmac } from "@/lib/auth";
import { sql } from "drizzle-orm";

function actionFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return actionFiles(p);
    return /\.tsx?$/.test(n) && /^\s*["']use server["']/.test(readFileSync(p, "utf8")) ? [p] : [];
  });
}
const FILES = actionFiles("src/app/admin/(app)");

async function rowCounts(): Promise<Record<string, number>> {
  const r = await db.execute(sql`select tablename as t from pg_tables where schemaname = 'public'`);
  const rows = ((r as { rows?: unknown[] }).rows ?? (r as unknown as unknown[])) as { t: string }[];
  const out: Record<string, number> = {};
  for (const { t } of rows) {
    const c = await db.execute(sql.raw(`select count(*)::int as n from "${t}"`));
    out[t] = Number((((c as { rows?: { n: number }[] }).rows ?? (c as unknown as { n: number }[]))[0]).n);
  }
  return out;
}

const refused = (v: unknown) =>
  v === null || v === undefined || v === false ||
  (typeof v === "object" && v !== null && ("error" in v || (v as { ok?: unknown }).ok === false || (v as { refused?: unknown }).refused === true));

async function callAll(): Promise<{ open: string[]; called: number }> {
  const open: string[] = [];
  let called = 0;
  for (const f of FILES) {
    const mod = (await import(/* @vite-ignore */ `../${f}`)) as Record<string, unknown>;
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== "function") continue;
      called++;
      const fd = new FormData();
      let ok = false;
      try {
        ok = refused(await (fn as (a?: unknown, b?: unknown) => unknown)(fd, fd));
      } catch (e) {
        ok = /REDIRECT \/admin|NOT_FOUND|sign|not allowed|Owner|permission|staff/i.test(String((e as Error)?.message ?? e));
      }
      if (!ok) open.push(`${f} ${name}`);
    }
  }
  return { open, called };
}

/** Money, price, tax, books and settings tables: a driver must never change them (Website-First p9 §13). */
const MONEY = /pay|book|refund|invoice|price|discount|coupon|tax|setting|credit|deposit|expense|offer/i;
const only = (c: Record<string, number>) => Object.fromEntries(Object.entries(c).filter(([t]) => MONEY.test(t)));

describe("O13: every Admin server action refuses when nobody is signed in", () => {
  it("each one refuses and writes nothing", async () => {
    expect(FILES.length).toBeGreaterThan(50);
    const before = await rowCounts();
    const { open, called } = await callAll();
    expect(called).toBeGreaterThan(300);
    expect(open).toEqual([]);
    expect(await rowCounts()).toEqual(before);
  }, 300_000);
  it("a signed-in Delivery driver calling every action directly changes no money, price, tax, books or settings row", async () => {
    process.env.AUTH_SECRET ||= "test-secret-for-o13-permissions-sweep";
    const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver O13", phone: "+18455550913", role: "delivery", active: true }).returning();
    who.token = "o13-driver-token";
    await db.insert(schema.adminSessions).values({ userId: driver.id, method: "sms_code", tokenHash: hmac(who.token), expiresAt: new Date(Date.now() + 86_400_000) });
    expect((await currentStaff())?.role).toBe("delivery"); // the sweep really runs signed in as the driver
    const before = only(await rowCounts());
    const { called } = await callAll();
    who.token = "";
    expect(called).toBeGreaterThan(300);
    expect(only(await rowCounts())).toEqual(before);
  }, 300_000);
});
