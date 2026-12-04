import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-2-12 (approved Dec 3, 2026): one test that signs in as a Delivery driver, and once as nobody, against
   EVERY Admin download and Admin address under src/app/api/admin (found by itself, so a new one cannot be missed).
   Nobody signed in: always refused. A driver: refused, except the few a driver uses on their own stops (listed below,
   each with why). */
const who = vi.hoisted(() => ({ staff: null as null | { userId: number | null; role: string; name: string; sessionId?: number | null } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  currentStaff: async () => who.staff,
}));

function routes(dir = "src/app/api/admin"): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? routes(p) : n === "route.ts" ? [p] : [];
  });
}
const ALL = routes();
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Addresses a driver may open, and why (anything else must refuse a driver). */
const DRIVER_MAY: Record<string, string> = {};

async function call(file: string, method: string) {
  const mod = (await import(/* @vite-ignore */ "../" + file.replace(/\.ts$/, ""))) as Record<string, unknown>;
  const fn = mod[method] as ((req: Request, ctx: unknown) => Promise<Response>) | undefined;
  if (!fn) return null;
  const url = "https://hupup.example/" + file.replace(/^src\/app\//, "").replace(/\/route\.ts$/, "").replace(/\[[^\]]+\]/g, "1") + "?report=pl&format=csv";
  const params = Promise.resolve(new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : k === "report" ? "orders" : "1") }));
  const req = new Request(url, method === "GET" ? undefined : { method, body: "{}", headers: { "content-type": "application/json" } });
  try {
    return await fn(req, { params });
  } catch (e) {
    const d = (e as { digest?: string })?.digest ?? "";
    if (/NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR/.test(d)) return new Response(null, { status: 303 });
    throw new Error(`${method} ${file} threw: ${String(e)}`);
  }
}

describe("CR-2-12 a driver against every Admin address", () => {
  it("finds every Admin address", () => {
    expect(ALL.length).toBeGreaterThan(20);
    for (const f of ALL) expect(METHODS.some((m) => new RegExp(`export (async )?function ${m}\\b|export const ${m}\\b`).test(readFileSync(f, "utf8"))), f).toBe(true);
  });
  it("nobody signed in is refused everywhere", async () => {
    who.staff = null;
    const open: string[] = [];
    for (const f of ALL) for (const m of METHODS) {
      const r = await call(f, m);
      if (r && r.status < 300) open.push(`${m} ${f} ${r.status}`);
    }
    expect(open).toEqual([]);
  });
  it("a Delivery login is refused everywhere a driver has no business", async () => {
    who.staff = { userId: 77, role: "delivery", name: "Driver", sessionId: null };
    const open: string[] = [];
    let called = 0;
    for (const f of ALL) for (const m of METHODS) {
      const r = await call(f, m);
      if (r) called++;
      if (r && r.status < 300 && !DRIVER_MAY[`${m} ${f}`]) open.push(`${m} ${f} ${r.status}`);
    }
    expect(open).toEqual([]);
    expect(called).toBeGreaterThanOrEqual(ALL.length);
  });
  it("control: the same calls do reach the addresses (the Owner gets the orders download and the activity list)", async () => {
    who.staff = { userId: 1, role: "owner", name: "Owner", sessionId: null };
    for (const f of ["src/app/api/admin/orders.csv/route.ts", "src/app/api/admin/activity/export/route.ts"]) {
      const r = await call(f, "GET");
      expect(r?.status, f).toBe(200);
    }
  });
});
