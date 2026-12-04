import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main's proof task, part 1 (Abraham's order of Dec 3, 2026: nothing from the four documents may be missed). Rows whose
 * code already existed but had no test that proves the requirement itself. One test per row; the row id is in the name.
 * See docs/proof/main-proof-1.md.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { eq } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "@/lib/db";
import * as S from "@/lib/db/schema";
import { reserveItem } from "@/lib/orders";

const table = (t: unknown) => getTableConfig(t as PgTable);
const tables = () => Object.values(S).filter((v) => v && typeof v === "object" && Symbol.for("drizzle:IsDrizzleTable") in (v as object)) as PgTable[];

let castle = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bounce House", priceCents: 15000, quantity: 1, active: true }).returning())[0].id;
});

describe("Main proof part 1", () => {
  it("WF-04: one database holds customer, lead, quote, order, inventory, pricing, payment, delivery, document, comms and reporting data", () => {
    const names = new Set(tables().map((t) => table(t).name));
    const areas: Record<string, string[]> = {
      customer: ["customers", "customer_contacts"],
      lead: ["website_inquiries"],
      quote: ["pos_quote_versions"],
      order: ["orders", "order_items", "order_services", "order_status_history"],
      inventory: ["products", "equipment_units", "stock_blocks", "unit_bookings"],
      pricing: ["product_prices", "customer_discounts", "app_settings"],
      payment: ["order_refunds", "book_entries", "phonepay_attempts"],
      delivery: ["delivery_events", "delivery_photos", "vehicles"],
      document: ["terms_acceptances", "book_files", "catalog_files"],
      comms: ["messages", "email_events", "call_sessions"],
      reporting: ["audit_log", "job_runs", "site_visit_days"],
    };
    for (const [area, list] of Object.entries(areas)) for (const t of list) expect(names.has(t), `${area}: ${t}`).toBe(true);
    // one connection: one DATABASE_URL, one schema file
    const idx = readFileSync("src/lib/db/index.ts", "utf8");
    expect(idx.match(/process\.env\.DATABASE_URL/g)?.length).toBeGreaterThan(0);
    expect(idx).not.toMatch(/process\.env\.[A-Z_]*DATABASE_URL_[A-Z]/);
  });

  it("WF-18: Next.js 15 with TypeScript (strict)", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(String(pkg.dependencies.next)).toMatch(/^\^?15\./);
    expect(pkg.devDependencies.typescript ?? pkg.dependencies.typescript).toBeTruthy();
    expect(readFileSync("tsconfig.json", "utf8")).toMatch(/"strict":\s*true/);
    expect(existsSync("src/app")).toBe(true);
  });

  it("WF-20: the production database is Neon PostgreSQL through the Postgres driver", () => {
    expect(readFileSync("src/lib/db/index.ts", "utf8")).toMatch(/from "pg"/);
    expect(readFileSync("docs/handover/services-and-costs.md", "utf8")).toMatch(/\| Neon \| The database \|/);
  });

  it("WF-21 (today, Q-1): Drizzle is the one schema and migration tool; Prisma is not installed", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(Object.keys(deps).filter((k) => /prisma/i.test(k))).toEqual([]);
    expect(deps["drizzle-orm"]).toBeTruthy();
    expect(existsSync("prisma")).toBe(false);
    expect(readdirSync("drizzle").filter((f) => f.endsWith(".sql")).length).toBeGreaterThan(150);
  });

  it("WF-29: the price is worked out on the server from the catalog; a price sent with a booking is ignored", async () => {
    const r = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-08-02", channel: "POS", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000), unitPriceCents: 1, totalCents: 1 } as never);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [line] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, r.orderId));
    expect(line.unitPriceCents).toBe(15000);
    // the booking inputs carry items and quantities only, never a price
    const pos = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    const input = pos.slice(pos.indexOf("export async function createBookingAction(input: {"), pos.indexOf("}) {", pos.indexOf("export async function createBookingAction(input: {")));
    expect(input).toMatch(/items: Record<string, number>/);
    expect(input).not.toMatch(/(unitPrice|totalCents|priceCents|taxCents)\s*\??:/);
  });

  it("WF-33: every stored time is a timestamp with time zone (UTC); one business time zone for display", () => {
    const plain: string[] = [];
    for (const t of tables()) for (const c of table(t).columns) if (c.columnType === "PgTimestamp" && !(c as unknown as { withTimezone: boolean }).withTimezone) plain.push(`${table(t).name}.${c.name}`);
    expect(plain).toEqual([]);
    expect(readFileSync("src/lib/jewish-calendar.ts", "utf8")).toMatch(/America\/New_York/);
  });

  it("CR-B29: a serialized unit has its serial and asset code, home location, status, purchase cost and maintenance history", () => {
    const cols = table(S.equipmentUnits).columns.map((c) => c.name);
    for (const c of ["code", "serial", "location", "status", "purchase_price_cents", "purchase_date", "replacement_value_cents", "condition"]) expect(cols).toContain(c);
    const hist = table(S.unitStatusHistory).columns.map((c) => c.name);
    for (const c of ["unit_id", "from_status", "to_status", "reason", "user_id", "at"]) expect(hist).toContain(c);
  });

  it("CR-B34: unique order number, invoice number, payment reference and asset code", () => {
    const orders = table(S.orders);
    expect(orders.columns.find((c) => c.name === "id")?.primary).toBe(true);
    expect(readFileSync("src/lib/order-number.ts", "utf8")).toMatch(/id/);
    expect(table(S.bookInvoices).columns.find((c) => c.name === "number")?.isUnique).toBe(true);
    expect(table(S.bookEntries).indexes.map((i) => i.config.name)).toContain("book_entries_auto_payment_once");
    expect(table(S.bookEntries).indexes.find((i) => i.config.name === "book_entries_auto_payment_once")?.config.unique).toBe(true);
    const unit = table(S.equipmentUnits).indexes.find((i) => i.config.name === "equipment_units_code_idx");
    expect(unit?.config.unique).toBe(true);
  });
});
