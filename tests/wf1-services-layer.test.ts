import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Plan row 29 (WF-1, WF-2, CR-1): the domain service layer, src/lib/services. Acceptance: "The full test suite passes
 * unchanged; the phone, Admin and website [use the same domain services]." No behavior change, so each service is a
 * thin re-export: every name it exports is the very same function object as the original in src/lib/*.ts.
 * Plan and baseline: docs/services-layer.md.
 */

import * as orders from "@/lib/services/orders";
import * as availability from "@/lib/services/availability";
import * as pricing from "@/lib/services/pricing";
import * as payments from "@/lib/services/payments";
import * as customers from "@/lib/services/customers";
import * as deliveries from "@/lib/services/deliveries";
// CR-B17 (Main proof part 1): the rest of the Complete Rental document's modules
import * as inventory from "@/lib/services/inventory";
import * as documents from "@/lib/services/documents";
import * as notifications from "@/lib/services/notifications";
import * as routing from "@/lib/services/routing";
import * as reports from "@/lib/services/reports";
import * as audit from "@/lib/services/audit";

const MODULES = { orders, availability, pricing, payments, customers, deliveries, inventory, documents, notifications, routing, reports, audit } as Record<string, Record<string, unknown>>;
const SERVICES = ["orders", "availability", "pricing", "payments", "customers", "deliveries", "inventory", "documents", "notifications", "routing", "reports", "audit"] as const;

/** The value re-exports of one service file: `export { a, b } from "@/lib/x"` → [["a", "@/lib/x"], ...]. */
function reExports(file: string): [name: string, from: string][] {
  const src = readFileSync(file, "utf8");
  const out: [string, string][] = [];
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}\s*from\s*"([^"]+)";/gm)) {
    for (const n of m[1].split(",").map((s) => s.trim()).filter(Boolean)) out.push([n, m[2]]);
  }
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

describe("WF-1 / WF-2 / CR-1: domain service layer", () => {
  for (const name of SERVICES) {
    it(`services/${name}: every export is the original function (same reference), nothing else`, async () => {
      const file = `src/lib/services/${name}.ts`;
      const src = readFileSync(file, "utf8");
      // A header comment saying what it owns and which channels call it
      expect(src.startsWith("/**")).toBe(true);
      expect(src).toMatch(/Channels:/);
      // No logic of its own: only export lines and comments
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").trim();
      for (const line of code.split("\n").filter((l) => l.trim())) expect(line).toMatch(/^export (type )?\{[^}]*\} from "@\/lib\/[a-z0-9-]+";$/);

      const pairs = reExports(file);
      expect(pairs.length).toBeGreaterThan(0);
      const svc = MODULES[name];
      for (const [fn, from] of pairs) {
        const orig = (await import(/* @vite-ignore */ from)) as Record<string, unknown>;
        expect(orig[fn], `${from} ${fn}`).toBeDefined();
        expect(svc[fn], `services/${name}.${fn}`).toBe(orig[fn]);
      }
      expect(Object.keys(svc).sort()).toEqual(pairs.map(([n]) => n).sort());
    });
  }

  it("CR-B17: the ten modules of the Complete Rental document each have a service (inventory, pricing, orders, payments, documents, notifications, routing, customers, reports, audit)", async () => {
    const all = (await import("@/lib/services")) as Record<string, unknown>;
    for (const m of ["inventory", "pricing", "orders", "payments", "documents", "notifications", "routing", "customers", "reports", "audit"]) expect(all[m], m).toBeTruthy();
    expect(inventory.setUnitStatus).toBe((await import("@/lib/units")).setUnitStatus);
    expect(documents.issueDoc).toBe((await import("@/lib/invoices")).issueDoc);
    expect(notifications.sendSms).toBe((await import("@/lib/notify")).sendSms);
    expect(routing.dayRunLinks).toBe((await import("@/lib/delivery-route")).dayRunLinks);
    expect(reports.reportFor).toBe((await import("@/lib/reports")).reportFor);
    expect(audit.listOrderFieldHistory).toBe((await import("@/lib/order-field-history")).listOrderFieldHistory);
  });

  it("the index groups the twelve services by name", async () => {
    const all = await import("@/lib/services");
    for (const name of SERVICES) expect(all[name]).toBe(MODULES[name]);
  });

  it("the main areas the plan names are there", async () => {
    const o =await import("@/lib/orders");
    const a = await import("@/lib/availability");
    const p = await import("@/lib/order-pricing");
    expect(orders.createOrderWithItems).toBe(o.createOrderWithItems);
    expect(orders.editOrderItems).toBe(o.editOrderItems);
    expect(orders.moveForWeather).toBe((await import("@/lib/weather-day")).moveForWeather);
    expect(orders.setOrderStatus).toBe(o.setOrderStatus);
    expect(orders.setHandPrice).toBe((await import("@/lib/hand-price")).setHandPrice);
    expect(availability.checkBookable).toBe(a.checkBookable);
    expect(availability.getUsage).toBe(a.getUsage);
    expect(availability.stockView).toBe((await import("@/lib/stock-view")).stockView);
    expect(pricing.quoteBooking).toBe(p.quoteBooking);
    expect(pricing.recalcSubtotal).toBe(o.recalcSubtotal);
    expect(pricing.priceTrace).toBe((await import("@/lib/price-trace")).priceTrace);
    expect(pricing.totalBreakdown).toBe((await import("@/lib/total-breakdown")).totalBreakdown);
    expect(payments.orderPayments).toBe((await import("@/lib/order-payments")).orderPayments);
    expect(payments.paymentLink).toBe((await import("@/lib/sola")).paymentLink);
    expect(customers.upsertCustomer).toBe(o.upsertCustomer);
    expect(deliveries.setStopStage).toBe((await import("@/lib/delivery-stop-steps")).setStopStage);
    expect(deliveries.markStopDone).toBe((await import("@/lib/delivery-stop-steps")).markStopDone);
  });

  it("the staff API (/api/v1/staff) takes its domain code only from src/lib/services", () => {
    // Plumbing that is not domain logic: the database, ids, dates, settings, the API helpers and their field views
    const PLUMBING = new Set(["@/lib/db", "@/lib/db-id", "@/lib/dates", "@/lib/settings", "@/lib/api-v1", "@/lib/api-v1-views"]);
    const files = walk("src/app/api/v1/staff");
    expect(files.length).toBeGreaterThanOrEqual(8);
    const bad: string[] = [];
    let viaServices = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*)"(@\/lib\/[^"]+)"/g)) {
        if (m[1].startsWith("@/lib/services/") || m[1] === "@/lib/services") viaServices++;
        else if (!PLUMBING.has(m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
    expect(viaServices).toBeGreaterThanOrEqual(6);
  });

  it("price-trace.ts reads the order through the orders service", () => {
    const src = readFileSync("src/lib/price-trace.ts", "utf8");
    expect(src).toContain('await import("@/lib/services/orders")');
    expect(src).not.toMatch(/["']@\/lib\/orders["']/);
  });

  /*
   * Guard: files that still import the order, availability or booking-price internals directly instead of
   * src/lib/services. The Dec 3, 2026 count is the baseline; a new direct import fails here, and moving a caller to
   * the services lowers the count (then lower BASELINE). The list: docs/services-layer.md.
   */
  const INTERNALS = /(?:from\s+|import\s*\(\s*)["']@\/lib\/(orders|availability|order-pricing)["']/;
  const BASELINE = 86; // Dec 3, 2026, after the staff API and price-trace.ts moved (list: docs/services-layer.md)

  it("no new direct import of the order, availability or pricing internals (baseline)", () => {
    const own = new Set(["src/lib/orders.ts", "src/lib/availability.ts", "src/lib/order-pricing.ts"]);
    const direct = walk("src")
      .filter((f) => !f.startsWith(join("src", "lib", "services")) && !own.has(f))
      .filter((f) => INTERNALS.test(readFileSync(f, "utf8")));
    expect(direct.length, direct.join("\n")).toBeLessThanOrEqual(BASELINE);
    expect(direct.some((f) => f.includes(join("api", "v1", "staff")))).toBe(false);
  });
});
