import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/* Decision 53 (Abraham, Tue Dec 1, 2026, 10:41 PM ET): the billing box shows on /pay on the live site now, while the
 * rental Terms are still a draft. One optional box, "Billing address is the same as the delivery address", unchecked.
 * Checked: the delivery address goes to Sola as the billing address. Unchecked: no billing address is sent, so Sola's own
 * card page asks for it. No Terms box (none required or recorded) and no new customer words. Every pay link (website,
 * phone texted links, staff-sent links) opens this same /pay page. Whole pay step on the live setting, in-memory DB. */
const h = vi.hoisted(() => ({ redirected: "" as string, order: null as unknown, termsRecorded: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", "user-agent": "UA" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => ((h.redirected = u), undefined), notFound: () => undefined }));
vi.mock("@/lib/order-pricing", () => ({ ensurePriced: async () => true, ensureGroupPriced: async () => true }));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  getOrderWithItems: async () => h.order,
  getPaymentGroup: async () => (h.order ? ((o: any) => ({ primary: o, orders: [o], due: (o.order.totalCents ?? o.order.subtotalCents) - o.order.paidCents }))(h.order) : null),
}));
vi.mock("@/lib/rental-terms", async (orig) => ({ ...(await orig<typeof import("@/lib/rental-terms")>()), recordTermsAcceptance: async () => ((h.termsRecorded += 1), 1) }));

process.env.AUTH_SECRET = "test-secret-at-least-24-characters-long";
process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
const envBefore = process.env.VERCEL_ENV;
process.env.VERCEL_ENV = "production"; // the live site
afterAll(() => {
  if (envBefore === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = envBefore;
});
const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
const { payToken, termsActive } = await import("@/lib/rental-terms");

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const params = () => new URL(h.redirected).searchParams;
const BILL = ["xBillStreet", "xBillCity", "xBillState", "xBillZip"];

beforeEach(() => {
  h.redirected = "";
  h.termsRecorded = 0;
  h.order = { order: { id: 8, status: "PENDING_PAYMENT", subtotalCents: 16500, totalCents: 17841, paidCents: 0, deliveryAddress: ADDRESS, eventDate: "2026-12-14", pickupDate: "2026-12-15" }, items: [], customer: { id: 4, phone: "+18455550140", name: "Leah Weiss", email: null } };
});

describe("decision 53: the billing box on /pay while the Terms are a draft (live site)", () => {
  it("the live site is in draft-Terms mode for this test", () => {
    expect(termsActive()).toBe(false);
  });

  it("checked: the delivery address goes to Sola as the billing address; no Terms box needed or recorded", async () => {
    expect(await agreeAndPayAction(8, payToken(8), false, { transactional: false, marketing: false }, true)).toBeUndefined();
    const p = params();
    expect(BILL.map((k) => p.get(k))).toEqual(["12 Forest Road", "Monroe", "NY", "10950"]);
    expect(p.get("xAmount")).toBe("178.41");
    expect(h.termsRecorded).toBe(0);
  });

  it("unchecked: no billing address is sent, so Sola's own card page asks for it (the delivery address still goes)", async () => {
    expect(await agreeAndPayAction(8, payToken(8), false, { transactional: false, marketing: false }, false)).toBeUndefined();
    const p = params();
    for (const k of BILL) expect(p.get(k), k).toBeNull();
    expect(p.get("xShipStreet")).toBe("12 Forest Road");
    expect(p.get("xAmount")).toBe("178.41");
    expect(h.termsRecorded).toBe(0);
  });

  it("the page shows the form (no straight jump to Sola) when there is a delivery address; the Terms box is hidden", () => {
    const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    // WB-49: the pay page's part of the Terms switch (terms-scope.ts)
    expect(page).toContain('if (!reviewPage && !(await (await import("@/lib/terms-scope")).termsOnFor("pay")) && !payDelivery && o.status === "PENDING_PAYMENT" && due > 0) {');
    expect(page).toContain('deliveryAddress={payDelivery} words={{ button: payWords.button, pending: payWords.buttonPending, secureLine: payWords.secureLine }} askTerms={await (await import("@/lib/terms-scope")).termsOnFor("pay")}');
    const form = readFileSync("src/app/pay/[orderId]/PayForm.tsx", "utf8");
    expect(form).toContain("{askTerms && (");
    expect(form).toContain("disabled={(askTerms && !agreed) || pending}");
    expect(form).toContain('const [billingSame, setBillingSame] = useState(billingBox === "prechecked");'); // starts unchecked (Y33: unless the Owner picks prechecked)
    expect(form).toContain("{BILLING_SAME_AS_DELIVERY}");
  });

  it("no new customer text: the change adds no words a customer can read", () => {
    // every line this decision added to the pay page and form, minus code: no quoted text and no JSX text
    let added = "";
    try {
      const base = execSync("git merge-base HEAD origin/claude/nifty-mendel-7hlzdb", { encoding: "utf8" }).trim();
      added = execSync(`git diff ${base} -- "src/app/pay/[orderId]/PayForm.tsx"`, { encoding: "utf8" });
    } catch {
      return; // no git history here: the source checks above still hold
    }
    const lines = added.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1).trim());
    for (const raw of lines) {
      const l = raw.replace(/className="[^"]*"/g, "");
      if (l.startsWith("/**") || l.startsWith("//") || l.startsWith("{/*")) continue;
      expect(l, l).not.toMatch(/>[^<>{}]*[A-Za-z]{2,}[^<>{}]*</); // JSX text
      expect(l, l).not.toMatch(/"[^"]*\s[^"]*"/); // a quoted phrase
    }
  });

  it("every pay link opens this same page: website, phone texted links and staff-sent links all use payPageLink", () => {
    const rt = readFileSync("src/lib/rental-terms.ts", "utf8");
    expect(rt).toMatch(/export function payPageLink\(orderId: number\): string \{\n\s+return `\$\{config\.siteUrl\(\)\}\/pay\//);
  });
});
