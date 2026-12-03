import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-15 test 10 (Website-First p.10, Dec 3, 2026): "role tests prove drivers cannot see financial data and
   customers cannot access Admin." A Delivery login is refused every money download (orders, Books, reports with money,
   activity, customers, backup); a visitor who is not signed in is refused every Admin download. */
const who = vi.hoisted(() => ({ staff: null as null | { userId: number | null; role: string; name: string } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => who.staff }));

import { REPORT_SECTION } from "@/lib/reports";

const MONEY = /\$|total|paid|balance|revenue|amount|price|refund|tax|cents/i;
const get = (url: string) => new Request(`https://hupup.example${url}`);
const DOWNLOADS: [string, () => Promise<{ GET: (req: Request, ctx: never) => Promise<Response> }>, string, object?][] = [
  ["orders.csv", () => import("@/app/api/admin/orders.csv/route") as never, "/api/admin/orders.csv"],
  ["books export", () => import("@/app/api/admin/books/export/route") as never, "/api/admin/books/export?report=pl"],
  ["activity export", () => import("@/app/api/admin/activity/export/route") as never, "/api/admin/activity/export"],
  ["directory export", () => import("@/app/api/admin/directory/export/route") as never, "/api/admin/directory/export"],
  ["backup", () => import("@/app/api/admin/backup/route") as never, "/api/admin/backup"],
  ["customer export", () => import("@/app/api/admin/customers/[id]/export/route") as never, "/api/admin/customers/1/export", { params: Promise.resolve({ id: "1" }) }],
];

let customerId = 0;
beforeAll(async () => {
  const { db, schema } = await import("@/lib/db");
  customerId = (await db.insert(schema.customers).values({ name: "Driver Test", phone: "+18455550123" }).returning())[0].id;
  void customerId;
});

describe("drivers see no money; customers get no Admin (WF-15 test 10)", () => {
  it("a Delivery login is refused every money download", async () => {
    who.staff = { userId: 77, role: "delivery", name: "Driver" };
    for (const [name, load, url, ctx] of DOWNLOADS) {
      const { GET } = await load();
      const r = await GET(get(url), (ctx ?? {}) as never);
      expect([401, 403, 404], name).toContain(r.status); // 404: refused without saying the download exists
    }
  });
  it("a Delivery login gets no report with money in it", async () => {
    who.staff = { userId: 77, role: "delivery", name: "Driver" };
    const { GET } = await import("@/app/api/admin/export/[report]/route");
    for (const key of Object.keys(REPORT_SECTION)) {
      const r = await GET(get(`/api/admin/export/${key}?format=csv`), { params: Promise.resolve({ report: key }) });
      if (r.status === 200) {
        const header = (await r.text()).split("\n")[0];
        expect(header, `report ${key} header`).not.toMatch(MONEY);
      } else expect([401, 403], key).toContain(r.status);
    }
  });
  it("a driver's own task lists (tasks, hours) carry no money columns; the projects list is the Owner's", async () => {
    who.staff = { userId: 77, role: "delivery", name: "Driver" };
    const { GET } = await import("@/app/api/admin/tasks/export/route");
    for (const report of ["tasks", "time"]) {
      const r = await GET(get(`/api/admin/tasks/export?report=${report}&format=csv`));
      if (r.status === 200) expect((await r.text()).split("\n")[0], report).not.toMatch(MONEY);
      else expect([401, 403], report).toContain(r.status);
    }
    expect([401, 403]).toContain((await GET(get("/api/admin/tasks/export?report=projects"))).status);
  });
  it("a visitor who is not signed in (a customer) is refused every Admin download", async () => {
    who.staff = null;
    for (const [name, load, url, ctx] of DOWNLOADS) {
      const { GET } = await load();
      expect([401, 403, 404], name).toContain((await GET(get(url), (ctx ?? {}) as never)).status);
    }
    const { GET } = await import("@/app/api/admin/export/[report]/route");
    for (const key of Object.keys(REPORT_SECTION)) expect((await GET(get(`/api/admin/export/${key}`), { params: Promise.resolve({ report: key }) })).status).toBe(401);
  });
});
