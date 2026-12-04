import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Main proof (Dec 3, 2026): Customer App (CA) and Employee/Driver App (ED) rows are a future phase (Part 0: no app is
 * built; no customer logins, no customer access to records, no self-service booking). Where a row names a backend
 * piece, this checks the piece exists on the server today, so the app would reuse it rather than rebuild it. The
 * behavior of each piece is proved in its own test, named beside it.
 */
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

describe("Customer App rows: the backend pieces they name", () => {
  it("CA-01: no customer app, sign-up or customer login exists; the phone stays the main channel", () => {
    const app = walk("src/app").map((f) => f.replace(/\\/g, "/")).filter((f) => !f.startsWith("src/app/admin/")); // staff screens
    expect(app.some((f) => /\/(account|signup|sign-up|register|my-orders|customer-login)\//i.test(f))).toBe(false);
    expect(existsSync("docs/future-apps-backend.md")).toBe(true);
  });
  it("CA-02 / ED-01: one backend: the staff API and every channel take availability, prices and orders from the same services", async () => {
    const av = await import("@/lib/services/availability");
    const pr = await import("@/lib/services/pricing");
    expect(av.checkBookable).toBe((await import("@/lib/availability")).checkBookable);
    expect(pr.quoteBooking).toBe((await import("@/lib/order-pricing")).quoteBooking);
    expect(readFileSync("src/app/api/v1/staff/availability/route.ts", "utf8")).toContain('await import("@/lib/services/availability")');
  });
  it("CA-04: /api/v1 keys belong to staff only and are refused without a staff member; customers have no key and no session", async () => {
    const api = readFileSync("src/lib/api-v1.ts", "utf8");
    expect(api).toContain("STAFF ONLY: a key belongs to one active staff member");
    expect(api).toContain('return { ok: false, message: "Choose an active staff member." }');
    const routes = walk("src/app/api/v1").filter((f) => f.endsWith("route.ts"));
    for (const f of routes) {
      const src = readFileSync(f, "utf8");
      // the catalog is the one public route: read only, public columns only
      if (f.includes(join("v1", "catalog"))) expect(src).not.toMatch(/export async function (POST|PATCH|PUT|DELETE)/);
      // the one exception: Website's partner availability API (src/app/api/v1/availability/route.ts, switch
      // siteApiPartnersOn, Off) uses a partner's own key, not a staff key; read only, refused while Off or without a
      // valid partner key (its behaviour: tests/new-plan-partner-api.test.ts)
      else if (f.replace(/\\/g, "/") === "src/app/api/v1/availability/route.ts") {
        expect(src).not.toMatch(/export async function (POST|PATCH|PUT|DELETE)/);
        expect(src).toMatch(/if \(s\.siteApiPartnersOn !== true\) return Response\.json\(\{ error: "not available" \}, \{ status: 404/);
        expect(src).toMatch(/if \(!partnerFor\(s, key\)\) return Response\.json\(\{ error: "key not accepted" \}, \{ status: 401/);
      } else expect(src, f).toMatch(/staffRoute(<[^>]*>)?\(/);
    }
    // the partner key check itself: Off refuses every key; On refuses a missing or unknown key
    const { partnerFor } = await import("@/lib/partner-api");
    const KEY = "abcdefghijklmnopqrstuvwx12";
    expect(partnerFor({ siteApiPartnersOn: false, siteApiPartners: `Planner | ${KEY}` }, KEY)).toBeNull();
    expect(partnerFor({ siteApiPartnersOn: true, siteApiPartners: `Planner | ${KEY}` }, null)).toBeNull();
    expect(partnerFor({ siteApiPartnersOn: true, siteApiPartners: `Planner | ${KEY}` }, "zyxwvutsrqponmlkjihgfedc98")).toBeNull();
    expect(partnerFor({ siteApiPartnersOn: true, siteApiPartners: `Planner | ${KEY}` }, KEY)?.name).toBe("Planner");
    expect(existsSync("tests/new-plan-partner-api.test.ts")).toBe(true);
  });
  it("CA-06: the home screen pieces that exist: the public catalog (Off by default) and announcements", () => {
    expect(existsSync("src/app/api/v1/catalog/route.ts")).toBe(true);
    expect(existsSync("src/lib/announcements.ts")).toBe(true);
    expect(existsSync("tests/new-plan-catalog-api.test.ts")).toBe(true);
  });
  it("CA-12: the central engine pieces: the pickup day, holds, blocks, accessories, buffers, one winner, alternatives", () => {
    for (const f of ["wf19-block-pickup-day", "cr15-wf21-hold-minutes", "wf-stock-blocks", "wf16-accessory-stock", "cr7-rental-buffers", "proof2-cr-b41-order-buffers", "race-pos-phone.int", "proof2-cr-b43-b44-b59-b60-b62-pricing"]) expect(existsSync(`tests/${f}.test.ts`), f).toBe(true);
  });
  it("CA-13: quotes with versions exist for staff (/api/v1/staff/quotes); nothing is shown to customers", () => {
    expect(existsSync("src/app/api/v1/staff/quotes/[id]/route.ts")).toBe(true);
    expect(readFileSync("src/app/api/v1/staff/quotes/[id]/route.ts", "utf8")).toMatch(/staffRoute(<[^>]*>)?\("quotes:read"/);
  });
});

describe("Employee/Driver App rows: the backend pieces they name", () => {
  it("ED-07: password again before sensitive actions exists (reauthOn, Off)", async () => {
    const r = await import("@/lib/reauth");
    expect(typeof r.reauthOn).toBe("function");
    expect(existsSync("tests/ea3-reauth.test.ts")).toBe(true);
  });
  it("ED-08: a lost phone is handled on the server: sign out everywhere and revoke the app key", async () => {
    expect(typeof (await import("@/lib/auth")).revokeSessions).toBe("function");
    expect(typeof (await import("@/lib/api-v1")).revokeStaffKey).toBe("function");
  });
  it("ED-09 / ED-10: every staff API call runs the switch, the key, the rate limit and the same Admin screen tick; today's stops route exists", () => {
    const api = readFileSync("src/lib/api-v1.ts", "utf8");
    expect(api).toMatch(/if \(!\(await apiV1On\(\)\)\) return notAvailable\(\);[\s\S]*callerFor\(req\)[\s\S]*scopeRefusal/);
    expect(existsSync("src/app/api/v1/staff/deliveries/route.ts")).toBe(true);
  });
  it("ED-21: vehicles, helpers (crews), capacity and crew warnings exist (vehiclesOn, Off)", async () => {
    const v = await import("@/lib/vehicles");
    expect(typeof v.crewWarnings).toBe("function");
    expect(typeof v.vehicleLoad).toBe("function");
  });
  it("ED-25 / ED-26 / ED-18 / ED-14: one-time keys, the event list, photo types and taking back a stop are built (each Off)", () => {
    for (const f of ["proof2-staff-app-backend"]) expect(existsSync(`tests/${f}.test.ts`)).toBe(true);
    expect(readFileSync("src/lib/api-v1.ts", "utf8")).toContain("export async function idempotent(");
    expect(readFileSync("src/lib/delivery-stop-steps.ts", "utf8")).toContain("export async function undoStopDone(");
  });
});
