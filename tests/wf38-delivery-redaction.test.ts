import { beforeAll, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isValidElement } from "react";

/*
 * New plan WF-38 (Website-First 9 §13, test 10): "A Delivery login asking for an order gets no prices, balances or
 * payment details, also by direct request." Signed in for real as a Delivery driver (a session row and its cookie, so
 * requireAdmin, requireOwner, requireStaff and every route's own check run as they do live), this asks for one of the
 * driver's own stops, an order with distinctive money on it, through every way in:
 *   1. every Admin page, rendered (server components resolved, the props each browser component receives included);
 *   2. every Admin server action, called directly (its return value, thrown message or redirect address);
 *   3. every /api/admin download and file route (and the two Admin route files).
 * None may carry the order's amounts, its card's last 4, its Sola or Stripe reference, a money field name or "$<digit>".
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ token: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (who.token && n === "hup_admin" ? { name: n, value: who.token } : undefined), set: () => undefined, delete: () => undefined, getAll: () => [], has: () => false }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.38", "user-agent": "wf38" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
  permanentRedirect: (u: string) => { throw new Error(`REDIRECT ${u}`); },
  usePathname: () => "/admin/deliveries",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: () => undefined, refresh: () => undefined, replace: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (f: unknown) => f }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => undefined }));
// nothing leaves the test (a driver's template text, the office's problem email)
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<object>()), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { currentStaff, hmac } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { balanceDueCents } from "@/lib/balance-due";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

// The order's money: unusual numbers, so a match is this order and nothing else
const MONEY = { subtotalCents: 81234, deliveryFeeCents: 3917, taxCents: 7681, totalCents: 92832, paidCents: 45678, offerDiscountCents: 1593, refundedCents: 2749, servicesCents: 6143, unitPriceCents: 81234, rateCents: 5827, bookCents: 45678 };
const SECRETS = ["7319", "SOLAREF98765", "pi_wf38secret", "Paid $456.78"];
const FIELD = /"(subtotalCents|totalCents|paidCents|deliveryFeeCents|taxCents|offerDiscountCents|refundedCents|refundDueAgainCents|handPriceCents|servicesCents|servicesTaxCents|balanceCents|balanceDueCents|amountCents|unitPriceCents|lineCents|cardLast4|last4|solaRefNum|stripePaymentId|paymentResult)"\s*:/;

let orderId = 0;
let customerId = 0;
let driverId = 0;
let taskId = 0;
let forbidden: string[] = [];

/** What in this text would tell a driver about the order's money (empty = nothing). */
function moneyIn(text: string, sample = false): string[] {
  const hits = forbidden.filter((f) => text.includes(f));
  const field = text.match(FIELD);
  if (field) hits.push(`field ${field[1]}`);
  const dollar = sample ? null : text.match(/\$\s?\d[\d,]*(\.\d\d)?/);
  if (dollar) hits.push(`amount ${dollar[0]}`);
  return hits;
}

function safeJson(v: unknown): string {
  const seen = new WeakSet();
  try {
    return JSON.stringify(v, (_k, x) => {
      if (typeof x === "function" || typeof x === "symbol") return undefined;
      if (typeof x === "bigint") return String(x);
      if (x && typeof x === "object") {
        if (seen.has(x)) return undefined;
        seen.add(x);
      }
      return x;
    }) ?? "";
  } catch {
    return String(v);
  }
}

/** Every browser component ("use client" file) in the app: what one receives as props is sent to the browser. */
const CLIENT = new Set<unknown>();
async function loadClientComponents() {
  for (const f of files("src", (n, p) => /\.tsx?$/.test(n) && /^\s*["']use client["']/.test(readFileSync(p, "utf8")))) {
    try {
      const mod = (await import(/* @vite-ignore */ `../${f}`)) as Record<string, unknown>;
      for (const v of Object.values(mod)) if (typeof v === "function" || (v && typeof v === "object")) CLIENT.add(v);
    } catch {
      // a browser file that cannot load in Node is not one these pages use
    }
  }
}

/**
 * The page as the driver's browser gets it: the text and attributes it renders, and the props of every browser
 * component in it (those are sent to the browser as they are). Server components are run (async ones awaited); their
 * own props stay on the server, so only what they render is checked.
 */
async function flatten(node: unknown, out: string[], depth = 0): Promise<void> {
  if (depth > 200 || node === null || node === undefined || typeof node === "boolean") return;
  if (typeof node === "string" || typeof node === "number") return void out.push(String(node));
  if (node instanceof Promise) return flatten(await node, out, depth + 1);
  if (Array.isArray(node)) {
    for (const n of node) await flatten(n, out, depth + 1);
    return;
  }
  if (!isValidElement(node)) return void out.push(safeJson(node));
  const { type } = node as { type: unknown };
  const props = (node.props ?? {}) as Record<string, unknown>;
  const { children, ...rest } = props;
  if (CLIENT.has(type) || typeof type !== "function") out.push(safeJson(rest));
  if (CLIENT.has(type)) return flatten(children, out, depth + 1);
  if (typeof type === "function") {
    let rendered: unknown;
    try {
      rendered = await (type as (p: unknown) => unknown)(props);
    } catch (e) {
      // a redirect or not-found inside the page is the page's answer; anything else that cannot run here: its props
      if (/REDIRECT|NOT_FOUND/.test(String((e as Error)?.message))) throw e;
      out.push(safeJson(rest));
      return flatten(children, out, depth + 1);
    }
    return flatten(rendered, out, depth + 1);
  }
  if (type && typeof type === "object" && "render" in (type as object)) {
    try {
      return flatten(await (type as { render: (p: unknown, r: unknown) => unknown }).render(props, null), out, depth + 1);
    } catch {
      return flatten(children, out, depth + 1);
    }
  }
  return flatten(children, out, depth + 1);
}

function files(dir: string, test: (name: string, text: string) => boolean): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p, test);
    return test(n, p) ? [p] : [];
  });
}
const isServerActions = (n: string, p: string) => /\.tsx?$/.test(n) && /^\s*["']use server["']/.test(readFileSync(p, "utf8"));
// sign-in and the second step are not order data (and logging out would end the driver's session mid-sweep)
const ACTION_FILES = files("src/app/admin", isServerActions).filter((f) => !/admin\/(login|two-step)\//.test(f));
const PAGE_FILES = files("src/app/admin", (n) => n === "page.tsx").filter((f) => !/admin\/(login|two-step)\//.test(f));
const ROUTE_FILES = [...files("src/app/api/admin", (n) => n === "route.ts"), ...files("src/app/admin", (n) => n === "route.ts")];

const params = () => Promise.resolve({ id: String(orderId), orderId: String(orderId), report: "orders", key: "x", slug: "x" });

/** The status a /api/admin download answers the signed-in driver with. */
async function get(p: string, ctx: object = {}): Promise<number> {
  const mod = (await import(/* @vite-ignore */ `../src/app/api/admin/${p}/route`)) as { GET: (r: Request, c: unknown) => Promise<Response> };
  return (await mod.GET(new Request(`https://hupup.example/api/admin/${p}?report=pl`), ctx)).status;
}

beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-wf38-driver-redaction";
  await loadClientComponents();
  const today = todayISO();
  const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver Wf", phone: "+18455550138", role: "delivery", active: true }).returning();
  driverId = driver.id;
  const [cat] = await db.insert(schema.categories).values({ name: "Wf38 Bounce" }).returning();
  const [prod] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Wf38 Castle", priceCents: 81234 }).returning();
  const [cust] = await db.insert(schema.customers).values({ name: "Wf Customer", phone: "+18455550142" }).returning();
  customerId = cust.id;
  const [o] = await db
    .insert(schema.orders)
    .values({
      status: "CONFIRMED", channel: "PHONE", eventDate: today, pickupDate: today, customerId, deliveryDriverId: driverId, pickupDriverId: driverId,
      deliveryAddress: "12 Forest Road, Monroe", deliveryInfo: "Back yard, left side.",
      notes: "Gate code 4521.\nPaid $456.78 of $928.32; $471.54 still due (a partial card payment staff chose).",
      subtotalCents: MONEY.subtotalCents, deliveryFeeCents: MONEY.deliveryFeeCents, taxCents: MONEY.taxCents, totalCents: MONEY.totalCents, paidCents: MONEY.paidCents,
      offerDiscountCents: MONEY.offerDiscountCents, refundedCents: MONEY.refundedCents, servicesCents: MONEY.servicesCents,
      paymentMethod: "sola", solaRefNum: "SOLAREF98765", cardLast4: "7319", stripePaymentId: "pi_wf38secret",
    })
    .returning();
  orderId = o.id;
  await db.insert(schema.orderItems).values({ orderId, productId: prod.id, qty: 1, unitPriceCents: MONEY.unitPriceCents });
  await db.insert(schema.bookEntries).values({ entryDate: today, kind: "income", amountCents: MONEY.bookCents, orderId, method: "sola", ref: "SOLAREF98765" });
  [{ id: taskId }] = await db.insert(schema.tasks).values({ title: "Load the castle", assignedTo: driverId, orderId, dueDate: today }).returning();
  await db.insert(schema.staffRates).values({ userId: driverId, hourlyCents: MONEY.rateCents });
  await db.insert(schema.timeLogs).values({ taskId, userId: driverId, startedAt: new Date(Date.now() - 3_600_000), endedAt: new Date(), minutes: 60, rateCents: MONEY.rateCents });
  // every amount, as a number and as dollars, and the balance due the way the code works it out
  const cents = [...Object.values(MONEY), balanceDueCents(o), MONEY.totalCents - MONEY.paidCents, 47154];
  forbidden = [...new Set(cents.flatMap((c) => [String(c), (c / 100).toFixed(2), (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })]).concat(SECRETS))];
  who.token = "wf38-driver-token";
  await db.insert(schema.adminSessions).values({ userId: driverId, method: "sms_code", tokenHash: hmac(who.token), expiresAt: new Date(Date.now() + 86_400_000) });
});

describe("WF-38: a Delivery login gets no prices, balances or payment details", () => {
  it("really runs signed in as the driver", async () => {
    expect((await currentStaff())?.role).toBe("delivery");
    expect(forbidden).toContain("928.32");
    expect(moneyIn("Collect $471.54 first")).not.toEqual([]); // the checker itself catches money
  });

  it("the Deliveries screen shows the driver's stop (address, item, directions) and no money", async () => {
    const { default: DeliveriesPage } = await import("@/app/admin/deliveries/page");
    const out: string[] = [];
    await flatten(DeliveriesPage({ searchParams: Promise.resolve({ d: todayISO() }) }), out);
    const text = out.join("\n");
    expect(text).toContain("12 Forest Road, Monroe"); // the stop is there, so this checks a real stop
    expect(text).toContain("Wf38 Castle");
    expect(text).toContain("Gate code 4521"); // the directions stay; the payment line in the same note does not
    expect(moneyIn(text)).toEqual([]);
  });

  it("Tasks (list, month, time, labor, projects), a task, the printed lists, My Settings and Reports show the driver no money", async () => {
    const pages: [string, () => Promise<unknown>][] = [
      ...["list", "month", "time", "labor", "projects"].map((view): [string, () => Promise<unknown>] => [`tasks ${view}`, async () => (await import("@/app/admin/tasks/page")).default({ searchParams: Promise.resolve({ view }) as never })]),
      ["task", async () => (await import("@/app/admin/tasks/[id]/page")).default({ params: Promise.resolve({ id: String(taskId) }), searchParams: Promise.resolve({}) })],
      ...["tasks", "time"].map((report): [string, () => Promise<unknown>] => [`print ${report}`, async () => (await import("@/app/admin/tasks/print/page")).default({ searchParams: Promise.resolve({ report }) })]),
      ["my settings", async () => (await import("@/app/admin/my-settings/page")).default({ searchParams: Promise.resolve({}) })],
      ["reports", async () => (await import("@/app/admin/(app)/reports/page")).default({})],
    ];
    for (const [name, page] of pages) {
      const out: string[] = [];
      try {
        await flatten(page(), out);
      } catch (e) {
        if (!/REDIRECT|NOT_FOUND/.test(String((e as Error).message))) throw e;
      }
      expect(moneyIn(out.join("\n")), name).toEqual([]);
    }
  });

  it("every other Admin page (the order, orders, search, Dashboard, calendar, customers, Books...) sends the driver away or shows no money", async () => {
    expect(PAGE_FILES.length).toBeGreaterThan(60);
    const leaks: string[] = [];
    let away = 0;
    for (const f of PAGE_FILES) {
      const mod = (await import(/* @vite-ignore */ `../${f}`)) as { default?: (p: unknown) => unknown };
      if (typeof mod.default !== "function") continue;
      const out: string[] = [];
      try {
        await flatten(mod.default({ params: params(), searchParams: Promise.resolve({ id: String(orderId), q: "Wf Customer", d: todayISO() }) }), out);
      } catch (e) {
        const m = String((e as Error)?.message ?? e);
        if (/REDIRECT|NOT_FOUND/.test(m)) {
          away++;
          if (moneyIn(m).length) leaks.push(`${f}: ${m}`);
          continue;
        }
        // a page that fails here shows the driver nothing; only what it did render is checked
      }
      // the Owner's sample pages (/admin/mockups) show made-up prices, never an order's: only this order's money counts
      const hits = moneyIn(out.join("\n"), f.includes("/admin/mockups/"));
      if (hits.length) leaks.push(`${f}: ${hits.join(", ")}`);
    }
    expect(leaks).toEqual([]);
    expect(away).toBeGreaterThan(60); // the order page, search, Dashboard and the rest of Admin send a driver away
  }, 300_000);

  it("the order's own pages send the driver to Deliveries before reading anything", async () => {
    for (const f of ["orders/[id]/page", "orders/page", "search/page", "page", "calendar/page", "customers/[id]/page", "bookkeeping/page"]) {
      const { default: Page } = (await import(/* @vite-ignore */ `../src/app/admin/(app)/${f}`)) as { default: (p: unknown) => Promise<unknown> };
      await expect(Page({ params: params(), searchParams: Promise.resolve({ q: "Wf Customer" }) }), f).rejects.toThrow(f === "bookkeeping/page" ? /^REDIRECT \/admin$/ : /REDIRECT \/admin\/deliveries/); // Books sends to /admin, which sends a driver on to Deliveries
    }
  });

  it("every Admin server action, called directly by the driver, answers with no money", async () => {
    expect(ACTION_FILES.length).toBeGreaterThan(50);
    const leaks: string[] = [];
    let called = 0;
    const form = () => {
      const fd = new FormData();
      for (const k of ["orderId", "id", "order", "booking"]) fd.set(k, String(orderId));
      fd.set("customerId", String(customerId));
      fd.set("stop", "delivery");
      return fd;
    };
    for (const f of ACTION_FILES) {
      const mod = (await import(/* @vite-ignore */ `../${f}`)) as Record<string, unknown>;
      for (const [name, fn] of Object.entries(mod)) {
        if (typeof fn !== "function") continue;
        for (const args of [[form(), form()], [orderId, "delivery"], [orderId]]) {
          called++;
          let answer = "";
          try {
            answer = safeJson(await (fn as (...a: unknown[]) => unknown)(...args));
          } catch (e) {
            answer = String((e as Error)?.message ?? e);
          }
          const hits = moneyIn(answer);
          if (hits.length) leaks.push(`${f} ${name}(${typeof args[0]}): ${hits.join(", ")}`);
        }
      }
    }
    expect((await currentStaff())?.role).toBe("delivery"); // still the driver at the end
    expect(called).toBeGreaterThan(900);
    expect(leaks).toEqual([]);
  }, 600_000);

  it("the driver's own stop buttons answer with a message only, never the order", async () => {
    const { markDoneAction, sendTemplateAction, stageAction, uploadPhotoAction, signatureAction } = await import("@/app/admin/deliveries/actions");
    // a fresh copy of the stop (the sweep above may already have marked the first one delivered)
    const { eq } = await import("drizzle-orm");
    const [{ id: _id, createdAt: _c, updatedAt: _u, ...copy }] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    const [fresh] = await db.insert(schema.orders).values({ ...copy, status: "CONFIRMED" }).returning();
    const answers = [
      await stageAction(fresh.id, "delivery", "out_for_delivery"),
      await sendTemplateAction(fresh.id, "on_the_way"),
      await stageAction(fresh.id, "delivery", "problem", "Gate locked"),
      await markDoneAction(fresh.id, "delivery"),
      await uploadPhotoAction(new FormData()),
      await signatureAction(new FormData()),
    ];
    for (const a of answers) {
      expect(Object.keys(a).sort()).toEqual(["message", "ok"]);
      expect(moneyIn(a.message)).toEqual([]);
    }
    expect(answers[3]).toEqual({ ok: true, message: "Marked delivered." });
  });

  it("every /api/admin download and file answers the driver with a refusal or with no money", async () => {
    expect(ROUTE_FILES.length).toBeGreaterThan(25);
    const leaks: string[] = [];
    for (const f of ROUTE_FILES) {
      const mod = (await import(/* @vite-ignore */ `../${f}`)) as Record<string, unknown>;
      for (const method of ["GET", "POST"]) {
        const fn = mod[method] as ((req: Request, ctx: unknown) => Promise<Response>) | undefined;
        if (typeof fn !== "function") continue;
        const url = `https://hupup.example/${f.replace(/^src\/app\//, "").replace(/\/route\.ts$/, "")}?id=${orderId}&orderId=${orderId}&report=orders&format=csv`;
        let body = "";
        try {
          const r = await fn(new Request(url, { method, ...(method === "POST" ? { body: "{}" } : {}) }), { params: params() });
          body = `${r.status} ${r.headers.get("location") ?? ""} ${r.ok ? await r.text() : ""}`;
        } catch (e) {
          body = String((e as Error)?.message ?? e);
        }
        const hits = moneyIn(body);
        if (hits.length) leaks.push(`${method} ${f}: ${hits.join(", ")}`);
      }
    }
    expect(leaks).toEqual([]);
  }, 300_000);

  it("the order's CSV, the customer's file and the Books downloads are refused to the driver outright", async () => {
    // the order's two PDF downloads are behind Owner switches: turned on, so the refusal is the driver's role, not the switch
    await saveSetting("amendmentPdfOn" as never, true as never, null, "wf38 test");
    await saveSetting("signedCopyPdfOn" as never, true as never, null, "wf38 test");
    clearSettingsCache();
    try {
      expect([401, 403]).toContain(await get("orders.csv"));
      expect([401, 403]).toContain(await get("customers/[id]/export", { params: Promise.resolve({ id: String(customerId) }) }));
      expect([401, 403]).toContain(await get("order-changes/[id]", { params: Promise.resolve({ id: String(orderId) }) }));
      expect([401, 403]).toContain(await get("terms-copy/[id]", { params: Promise.resolve({ id: String(orderId) }) }));
      for (const p of ["books/export", "books/month-end", "books/year-end", "books/disaster-export"]) expect([401, 403], p).toContain(await get(p));
    } finally {
      await saveSetting("amendmentPdfOn" as never, false as never, null, "wf38 test");
      await saveSetting("signedCopyPdfOn" as never, false as never, null, "wf38 test");
      clearSettingsCache();
    }
  });

  it("a driver who still has the old per-person 'bookkeeping' override (before Staff > Roles) gets no Books and no orders CSV", async () => {
    // the old override is not a Staff > Roles screen, so the login still works as Delivery; it must not open the money
    await db.insert(schema.userPermissionOverrides).values({ userId: driverId, permission: "bookkeeping", allowed: true } as never);
    try {
      expect((await currentStaff())?.role).toBe("delivery");
      const B = await import("@/lib/books");
      const me = { role: "delivery", userId: driverId };
      expect([await B.canUseBooks(me), await B.canWriteBooks(me), await B.canExportBooks(me)]).toEqual([false, false, false]);
      expect([401, 403]).toContain(await get("orders.csv"));
      for (const p of ["books/export", "books/month-end", "books/year-end"]) expect([401, 403], p).toContain(await get(p));
      const { default: Books } = (await import("@/app/admin/(app)/bookkeeping/page")) as { default: (p: unknown) => Promise<unknown> };
      await expect(Books({ searchParams: Promise.resolve({}) })).rejects.toThrow(/^REDIRECT /);
      // the same old override still opens Books for a Secretary (nothing is taken from office staff)
      expect(await B.canUseBooks({ role: "secretary", userId: driverId })).toBe(true);
    } finally {
      const { and, eq } = await import("drizzle-orm");
      await db.delete(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, driverId), eq(schema.userPermissionOverrides.permission, "bookkeeping")));
    }
  });

  it("kept for Abraham to decide: with 'Drivers may mark Delivered while a balance is due' set to No, the stop says the balance to collect (and nothing else about money)", async () => {
    const [o2] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: todayISO(), pickupDate: todayISO(), customerId, deliveryDriverId: driverId, pickupDriverId: driverId, deliveryAddress: "14 Forest Road, Monroe", subtotalCents: MONEY.subtotalCents, deliveryFeeCents: MONEY.deliveryFeeCents, taxCents: MONEY.taxCents, totalCents: MONEY.totalCents, paidCents: MONEY.paidCents, cardLast4: "7319", solaRefNum: "SOLAREF98765" })
      .returning();
    await saveSetting("deliveryBalanceDueOk" as never, "no" as never, null, "wf38 test");
    clearSettingsCache();
    try {
      const { markDoneAction } = await import("@/app/admin/deliveries/actions");
      const r = await markDoneAction(o2.id, "delivery");
      expect(r.ok).toBe(false);
      const due = balanceDueCents(o2);
      expect(r.message).toContain(`Collect $${(due / 100).toFixed(2)} first`); // the one amount a driver may be told today
      const others = forbidden.filter((x) => x !== String(due) && x !== (due / 100).toFixed(2) && x !== (due / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }));
      expect(others.filter((x) => r.message.includes(x))).toEqual([]); // never the total, paid, card or reference
    } finally {
      await saveSetting("deliveryBalanceDueOk" as never, "yes" as never, null, "wf38 test");
      clearSettingsCache();
    }
  });
});
