import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Q22 (Abraham, Dec 1, 2026, 11:38 PM ET): the Stripe backup for when Sola fails, built in full and OFF by default.
 * Sola stays the only processor until the Owner turns "Stripe backup" on in Admin > Settings > Payments > Stripe Backup.
 * Stripe (test mode), Sola and Twilio are simulated here; every path runs through the real code.
 */
const h = vi.hoisted(() => ({
  emails: [] as { to: string; subject: string; text: string }[],
  owner: true,
  afterFns: [] as (() => Promise<void>)[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => void h.afterFns.push(fn) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  requireOwner: async () => {
    if (!h.owner) throw new Error("NEXT_REDIRECT owner only");
    return { userId: null, role: "owner", name: "Owner" };
  },
}));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { payToken } from "@/lib/rental-terms";
import { caller, eastern, pendingOrder, redirect as voiceRedirect } from "./helpers/payment-check2-common";

/* ---------- simulated services ---------- */
const SK = "sk_test_51HupUpBackupSecretKey0000";
const PK = "pk_test_51HupUpBackupPublishable0000";
const WH = "whsec_HupUpBackupWebhookSecret0000";
type Intent = { id: string; status: string; amount: number };
const S = {
  solaPage: "up" as "up" | "down" | "500" | "slow",
  solaRows: [] as Record<string, string>[],
  voids: [] as string[],
  sessions: new Map<string, { id: string; url: string; payment_intent: string; metadata: Record<string, string>; params: string }>(),
  intents: new Map<string, Intent>(),
  stripeCalls: [] as { method: string; path: string; auth: string; body: string }[],
  twilio: 200,
};
let seq = 0;
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const router = (async (input: string | URL, init: RequestInit = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  if (url.startsWith("https://secure.cardknox.com/")) {
    if (S.solaPage === "down") throw new TypeError("fetch failed");
    if (S.solaPage === "slow") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    return new Response("<html></html>", { status: S.solaPage === "500" ? 503 : 200 });
  }
  if (url.startsWith("https://x1.cardknox.com/")) {
    const cmd = JSON.parse(String(init.body)).xCommand;
    if (cmd === "cc:void" || cmd === "cc:voidrefund") {
      S.voids.push(JSON.parse(String(init.body)).xRefNum);
      return json({ xResult: "A" });
    }
    return json({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : S.solaRows });
  }
  if (url.startsWith("https://api.twilio.com/")) return S.twilio === 200 ? json({ status: "active" }) : json({}, S.twilio);
  if (url.startsWith("https://api.stripe.com")) {
    const u = new URL(url);
    const auth = String((init.headers as Record<string, string>)?.Authorization ?? "");
    S.stripeCalls.push({ method, path: u.pathname, auth, body: String(init.body ?? "") });
    if (auth !== `Bearer ${SK}`) return json({ error: { message: "Invalid API Key provided" } }, 401);
    const p = u.pathname;
    if (p === "/v1/balance") return json({ object: "balance", livemode: false });
    if (p === "/v1/checkout/sessions" && method === "POST") {
      const id = `cs_test_${++seq}`;
      const pi = `pi_test_${seq}`;
      const body = new URLSearchParams(String(init.body));
      S.intents.set(pi, { id: pi, status: "requires_payment_method", amount: Number(body.get("line_items[0][price_data][unit_amount]")) });
      const s = { id, url: `https://checkout.stripe.com/c/pay/${id}`, payment_intent: pi, metadata: { hup_backup: body.get("metadata[hup_backup]") ?? "", hup_order: body.get("metadata[hup_order]") ?? "" }, params: String(init.body) };
      S.sessions.set(id, s);
      return json(s);
    }
    let m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(p);
    if (m) return json({ ...S.sessions.get(m[1]), status: "complete", payment_status: "unpaid" });
    m = /^\/v1\/payment_intents\/([^/]+)(\/capture|\/cancel)?$/.exec(p);
    if (m) {
      const pi = S.intents.get(m[1])!;
      if (m[2] === "/capture") pi.status = "succeeded";
      if (m[2] === "/cancel") pi.status = "canceled";
      return json({ ...pi, latest_charge: { id: `ch_${pi.id}`, payment_method_details: { card: { last4: "4242", brand: "visa" } } } });
    }
    if (p === "/v1/refunds") return json({ id: `re_test_${++seq}`, status: "succeeded" });
    return json({ error: { message: `not simulated: ${p}` } }, 404);
  }
  throw new Error(`unexpected fetch ${url}`);
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.PUBLIC_SITE_URL = "https://hupup.example";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  process.env.ADMIN_EMAIL = "owner@example.test";
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.SOLA_API_KEY = "test";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  delete process.env.STRIPE_PHONE_PAY_MODE;
  delete process.env.STRIPE_REFUNDS_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  globalThis.fetch = router;
});
afterEach(() => {
  h.emails = [];
  h.owner = true;
  h.afterFns = [];
  S.solaPage = "up";
  S.solaRows = [];
  S.voids = [];
  S.stripeCalls = [];
  S.twilio = 200;
});

const sb = () => import("@/lib/stripe-backup");
const admin = () => import("@/app/admin/(app)/owner-settings/stripe-backup/actions");
const fd = (x: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(x)) f.set(k, v);
  return f;
};
/** Runs an Admin action; returns the message it shows. */
async function act(fn: (f: FormData) => Promise<unknown>, x: Record<string, string>): Promise<{ ok?: string; err?: string }> {
  try {
    await fn(fd(x));
  } catch (e) {
    const u = (e as { url?: string }).url;
    if (!u) throw e;
    const q = new URLSearchParams(u.split("?")[1]);
    return { ok: q.get("ok") ?? undefined, err: q.get("err") ?? undefined };
  }
  return {};
}
async function setupKeys() {
  const a = await admin();
  await act(a.saveKeyAction, { field: "publishable", value: PK });
  await act(a.saveKeyAction, { field: "secret", value: SK });
  await act(a.saveKeyAction, { field: "webhook", value: WH });
  await act(a.optionsAction, { timeoutSec: "20", onDown: "on", onTimeout: "on", onServerError: "on", connector: "Stripe_Backup_Connector" });
}
const turn = async (on: boolean) => act((await admin()).switchAction, { on: on ? "1" : "0" });
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const audit = async (action: string, id?: number) =>
  (await db.execute(sql`SELECT after FROM audit_log WHERE action = ${action} ${id ? sql`AND entity_id = ${String(id)}` : sql``} ORDER BY id`)).rows as { after: Record<string, unknown> }[];
let day = 0;
const newOrder = async () => pendingOrder(`2027-06-${String(++day).padStart(2, "0")}`, `CAsb${day}`);
async function pay(o: number): Promise<string> {
  const { agreeAndPayAction } = await import("@/app/pay/[orderId]/actions");
  const r = await agreeAndPayAction(o, payToken(o), true).catch((e: { url?: string }) => e.url ?? e);
  if (typeof r !== "string") throw new Error(`no redirect: ${JSON.stringify(r)}`);
  return r;
}
/** The customer finishes Stripe's test checkout page (the card is held) and comes back. */
async function finishCheckout(checkoutUrl: string, o: number) {
  const id = checkoutUrl.split("/").pop()!;
  S.intents.get(S.sessions.get(id)!.payment_intent)!.status = "requires_capture";
  const { GET } = await import("@/app/api/stripe/backup-return/route");
  const res = await GET(new Request(`https://hupup.example/api/stripe/backup-return?o=${o}&t=${encodeURIComponent(payToken(o))}&session_id=${id}`));
  return { id, res };
}
const sign = (payload: string, secret: string) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
};

describe("Q22 Admin: Owner only, keys encrypted (last 4), switch Off by default", () => {
  it("starts Off with nothing saved; the switch can't turn on until all three keys are saved", async () => {
    const b = await (await sb()).getBackup();
    expect(b.on).toBe(false);
    expect(b.timeoutSec).toBe(20);
    expect((await turn(true)).err).toMatch(/save.*Publishable key, Secret key, Webhook signing secret/i);
  });

  it("only the Owner can change it", async () => {
    h.owner = false;
    await expect((await admin()).saveKeyAction(fd({ field: "secret", value: SK }))).rejects.toThrow(/owner only/);
    await expect((await admin()).switchAction(fd({ on: "1" }))).rejects.toThrow(/owner only/);
    await expect((await admin()).testAction(fd({ which: "stripe" }))).rejects.toThrow(/owner only/);
  });

  it("keys are stored encrypted, shown as last 4 only; wrong shapes and mixed test/live keys are refused", async () => {
    const a = await admin();
    expect((await act(a.saveKeyAction, { field: "secret", value: "hello" })).err).toMatch(/does not look like a Stripe secret key/);
    await setupKeys();
    const raw = JSON.stringify((await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "stripe_backup")))[0].value);
    for (const k of [SK, PK, WH]) expect(raw).not.toContain(k);
    const v = await (await sb()).backupView();
    expect(v.keys.secret?.last4).toBe("0000");
    expect(JSON.stringify(v)).not.toContain(SK);
    expect(v.connector).toBe("Stripe_Backup_Connector");
    expect(v.mode).toBe("test");
    expect((await act(a.saveKeyAction, { field: "publishable", value: "pk_live_51HupUpLiveKey00001111" })).err).toMatch(/live key but the saved secret key is a test key/);
    // the audit log names the field and its last 4, never the value
    expect(JSON.stringify(await audit("settings.stripe_backup"))).not.toContain(SK);
    // the page renders last 4 only
    const { renderToStaticMarkup } = await import("react-dom/server");
    const Page = (await import("@/app/admin/(app)/owner-settings/stripe-backup/page")).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("•••• 0000");
    expect(html).not.toContain(SK);
    expect(html).toContain("Stripe Backup");
    expect(html).toContain("Test Stripe Connection");
    expect(html).toContain("Test Twilio Pay Connector");
    expect(html).toContain('data-sb-switch="off"');
    expect(html).not.toMatch(/uppercase/);
  });

  it("Test connection: plain pass or fail with the reason (Stripe and the Twilio Pay connector)", async () => {
    await setupKeys();
    const a = await admin();
    expect((await act(a.testAction, { which: "stripe" })).ok).toBe("Stripe: Pass. Connected to Stripe in test mode. Keys and webhook signing secret are saved.");
    // a wrong secret key: Stripe refuses it
    const s = await sb();
    const b = await s.getBackup();
    await db.update(schema.appSettings).set({ value: { ...b, keys: { ...b.keys, secret: { ...b.keys.secret!, enc: (await import("@/lib/api-keys")).encryptValue("sk_test_wrongwrongwrong000") } } } as never }).where(eq(schema.appSettings.key, "stripe_backup"));
    expect((await act(a.testAction, { which: "stripe" })).err).toBe("Stripe: Fail. Stripe did not accept the secret key (wrong or deleted key).");
    await setupKeys();
    // Twilio: the payment subaccount is not set up yet
    for (const k of ["TWILIO_PAY_ACCOUNT_SID", "TWILIO_PAY_AUTH_TOKEN", "TWILIO_PAY_SIP_DOMAIN", "TWILIO_PAY_SIP_USERNAME", "TWILIO_PAY_SIP_PASSWORD"]) delete process.env[k];
    expect((await act(a.testAction, { which: "twilio" })).err).toMatch(/^Twilio Pay connector: Fail\. The payment subaccount is not set up in Vercel yet/);
    Object.assign(process.env, { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" });
    S.twilio = 401;
    expect((await act(a.testAction, { which: "twilio" })).err).toMatch(/Fail\. Twilio did not accept/);
    S.twilio = 200;
    expect((await act(a.testAction, { which: "twilio" })).ok).toMatch(/^Twilio Pay connector: Pass\. .*"Stripe_Backup_Connector"/);
  });
});

describe("Q22 switch Off = Sola only", () => {
  it("Sola down with the backup Off: the customer still goes to Sola's card page, nothing goes to Stripe, the Owner is emailed", async () => {
    await setupKeys();
    await turn(false);
    S.solaPage = "down";
    const o = await newOrder();
    const to = await pay(o);
    expect(to).toMatch(/^https:\/\/secure\.cardknox\.com\/hupuptest\?/);
    for (const f of h.afterFns) await f(); // the check runs after the answer (the customer is never slowed down)
    expect(S.stripeCalls).toHaveLength(0);
    expect(h.emails.map((e) => e.subject)).toContain("Sola failed and Stripe backup is Off (website)");
    expect((await audit("payment.sola_failed_website", o))[0].after).toMatchObject({ failure: "down", backupUsed: false });
  });

  it("Sola up with the backup On: Sola's card page as always (Stripe never used)", async () => {
    await setupKeys();
    await turn(true);
    const o = await newOrder();
    expect(await pay(o)).toMatch(/^https:\/\/secure\.cardknox\.com\//);
    expect(S.stripeCalls).toHaveLength(0);
    await turn(false);
  });
});

describe("Q22 switch On, Stripe test mode end to end: pay link, refund", () => {
  it("Sola down: Stripe's checkout (card only held), Sola checked, then charged and recorded as a Stripe payment; the Owner is emailed; refund goes back through Stripe", async () => {
    await setupKeys();
    expect((await turn(true)).ok).toMatch(/Stripe backup is On/);
    S.solaPage = "down";
    const o = await newOrder();
    const to = await pay(o);
    expect(to).toMatch(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_/);
    const s = S.sessions.get(to.split("/").pop()!)!;
    const params = new URLSearchParams(s.params);
    expect(params.get("payment_intent_data[capture_method]")).toBe("manual");
    expect(params.get("line_items[0][price_data][unit_amount]")).toBe("15000");
    expect(params.get("line_items[0][price_data][product_data][name]")).toBe(`Hup Up Attractions order #${orderNumber(o)}`); // the phone keypad's own description
    expect(h.emails.map((e) => e.subject)).toContain("Sola failed: Stripe backup is taking payments (website)");
    // the customer pays on Stripe's page and comes back
    const { res } = await finishCheckout(to, o);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`https://hupup.example/paid?invoice=HU-${orderNumber(o)}&t=${encodeURIComponent(payToken(o))}`);
    // Sola was looked at first (its report), then the hold was charged
    expect(S.stripeCalls.map((c) => `${c.method} ${c.path}`)).toContain(`POST /v1/payment_intents/${s.payment_intent}/capture`);
    const row = await order(o);
    expect(row.paidCents).toBe(15000);
    expect(row.paymentMethod).toBe("stripe");
    expect(row.stripePaymentId).toBe(s.payment_intent);
    expect(row.status).toBe("CONFIRMED");
    expect(row.cardLast4).toBe("4242");
    const books = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o));
    expect(books.map((b) => [b.kind, b.amountCents, b.ref])).toContainEqual(["income", 15000, s.payment_intent]);
    expect(h.emails.find((e) => e.subject === `Payment through the Stripe backup: order #${orderNumber(o)}, $150.00`)).toBeTruthy();
    // Stripe's own notice for the same checkout (signed with the saved webhook secret): counted once
    const payload = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: s.id, metadata: s.metadata } } });
    const { POST } = await import("@/app/api/stripe/webhook/route");
    expect((await POST(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": sign(payload, WH) } }))).status).toBe(200);
    expect((await order(o)).paidCents).toBe(15000);
    expect(await audit("payment.stripe_backup", o)).toHaveLength(1);
    // a wrong signature is refused
    expect((await POST(new Request("https://hupup.example/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": sign(payload, "whsec_other") } }))).status).toBe(400);
    // refund: back through Stripe (the processor that charged), with the saved key, test mode
    const { refundOrder } = await import("@/lib/refunds");
    await refundOrder(o, "full", null);
    const refund = S.stripeCalls.find((c) => c.path === "/v1/refunds")!;
    expect(refund.auth).toBe(`Bearer ${SK}`);
    expect(new URLSearchParams(refund.body).get("payment_intent")).toBe(s.payment_intent);
    expect((await order(o)).refundedCents).toBe(15000);
    await turn(false);
  });

  it("Sola does not answer within the set seconds (or answers 5xx): the same switch; each failure type can be turned off", async () => {
    await setupKeys();
    await turn(true);
    S.solaPage = "slow";
    expect(await pay(await newOrder())).toMatch(/checkout\.stripe\.com/);
    S.solaPage = "500";
    expect(await pay(await newOrder())).toMatch(/checkout\.stripe\.com/);
    await act((await admin()).optionsAction, { timeoutSec: "30", onDown: "on", onTimeout: "on", connector: "Stripe_Backup_Connector" }); // server error unticked
    expect(await pay(await newOrder())).toMatch(/secure\.cardknox\.com/);
    expect((await (await sb()).getBackup()).timeoutSec).toBe(30);
    expect((await act((await admin()).optionsAction, { timeoutSec: "2" })).err).toMatch(/from 5 to 120/);
    await turn(false);
  });
});

describe("Q22 no double charge", () => {
  it("Sola approves late, before Stripe charges: Stripe's hold is released (nothing charged), the order is paid once by Sola", async () => {
    await setupKeys();
    await turn(true);
    S.solaPage = "down";
    const o = await newOrder();
    const to = await pay(o);
    // the Sola sale arrives (its report) while the customer is on Stripe's page
    S.solaRows = [{ xRefNum: "SOLALATE1", xAmount: "150.00", xEnteredDate: eastern(new Date()), xInvoice: `HU-${orderNumber(o)}`, xCommand: "cc:sale", xMaskedCardNumber: "4xxxxxxxxxxx1111" }];
    const { id } = await finishCheckout(to, o);
    const pi = S.sessions.get(id)!.payment_intent;
    expect(S.intents.get(pi)!.status).toBe("canceled");
    expect(S.stripeCalls.some((c) => c.path.endsWith("/capture"))).toBe(false);
    const row = await order(o);
    expect(row.paidCents).toBe(15000);
    expect(row.stripePaymentId).toBeNull();
    expect(h.emails.some((e) => /Stripe backup not charged/.test(e.subject))).toBe(true);
    await turn(false);
  });

  it("Sola approves late, after Stripe was charged: the Sola sale is voided in Sola; the order stays paid once (by Stripe)", async () => {
    await setupKeys();
    await turn(true);
    S.solaPage = "down";
    const o = await newOrder();
    await finishCheckout(await pay(o), o);
    expect((await order(o)).paidCents).toBe(15000);
    const { processSolaNotice } = await import("@/lib/sola-notice");
    const r = await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(o)}`, xRefNum: "SOLALATE2", xAmount: "150.00", xAuthAmount: "150.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: eastern(new Date()) });
    expect(await r.text()).toMatch(/voided/);
    expect(S.voids).toEqual(["SOLALATE2"]);
    expect((await order(o)).paidCents).toBe(15000);
    expect(h.emails.some((e) => /Late Sola payment voided/.test(e.subject))).toBe(true);
    await turn(false);
  });

  it("payments audit Dec 2: the same late Sola sale found by the Sola watch / sweep (no notice): voided in Sola too, the Owner emailed", async () => {
    await setupKeys();
    await turn(true);
    S.solaPage = "down";
    const o = await newOrder();
    await finishCheckout(await pay(o), o);
    S.voids = [];
    const { confirmFromSola } = await import("@/lib/sola-confirm");
    const txn = { refNum: "SOLALATE3", amountCents: 15000, at: new Date(), invoice: `HU-${orderNumber(o)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale", voided: false, refundedCents: 0, origRefNum: null };
    expect((await confirmFromSola(o, { source: "test", txns: [txn] as never })).result).toBe("already_paid");
    expect(S.voids).toEqual(["SOLALATE3"]);
    expect((await order(o)).paidCents).toBe(15000);
    expect((await confirmFromSola(o, { source: "test", txns: [txn] as never })).result).not.toBe("recorded");
    expect(S.voids).toEqual(["SOLALATE3"]); // never twice
    await turn(false);
  });

  it("an order already paid in Sola is never sent to Stripe's page", async () => {
    await setupKeys();
    await turn(true);
    S.solaPage = "down";
    const o = await newOrder();
    S.solaRows = [{ xRefNum: "SOLAPAID3", xAmount: "150.00", xEnteredDate: eastern(new Date()), xInvoice: `HU-${orderNumber(o)}`, xCommand: "cc:sale", xMaskedCardNumber: "4xxxxxxxxxxx1111" }];
    const to = await pay(o).catch((e) => String(e));
    expect(to).not.toMatch(/checkout\.stripe\.com/);
    expect(S.sessions.size).toBeGreaterThan(0); // (sessions from earlier tests only)
    expect([...S.sessions.values()].some((x) => x.metadata.hup_order === String(o))).toBe(false);
    await turn(false);
  });
});

describe("Q22 phone: Sola's payment line down -> Twilio Pay with the Stripe connector", () => {
  const PAYENV = { TWILIO_PAY_ACCOUNT_SID: "ACpay", TWILIO_PAY_AUTH_TOKEN: "pay-token", TWILIO_PAY_SIP_DOMAIN: "hupup-pay.sip.twilio.com", TWILIO_PAY_SIP_USERNAME: "hotline", TWILIO_PAY_SIP_PASSWORD: "pw" };
  async function phoneTry(sid: string) {
    const o = await pendingOrder(`2027-07-${String(++day % 28 + 1).padStart(2, "0")}`, sid);
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: new Date(Date.now() - 60_000), tryNumber: 1, callerPhone: "+18455550188" }).returning();
    return { o, a: a.id, call: caller(sid, "+18455550188") };
  }

  it("switch Off: the payment line and its backup number not answering goes back to the payment line as before; the Owner is emailed", async () => {
    Object.assign(process.env, PAYENV);
    await setupKeys();
    await turn(false);
    const { o, a, call } = await phoneTry("CAsbOff");
    expect(voiceRedirect(await call("phonepay-done", { DialCallStatus: "no-answer" }, `o=${o}&a=${a}&b=1`))).toBe(`phonepay-retry?o=${o}&n=0&nc=1`);
    expect(h.emails.map((e) => e.subject)).toContain("Sola failed and Stripe backup is Off (phone)");
  });

  it("switch On: the card is taken on the keypad (Twilio <Pay>, the saved Stripe connector); approved = paid as Stripe, the Owner is emailed", async () => {
    Object.assign(process.env, PAYENV);
    await setupKeys();
    await turn(true);
    const { o, a, call } = await phoneTry("CAsbOn");
    expect(voiceRedirect(await call("phonepay-done", { DialCallStatus: "failed" }, `o=${o}&a=${a}&b=1`))).toBe(`pay-keypad?o=${o}`);
    const keypad = await call("pay-keypad", {}, `o=${o}`);
    const uri = keypad.match(/<Sip [^>]*>([^<]+)<\/Sip>/)![1].replace(/&amp;/g, "&");
    const headers = Object.fromEntries([...new URL(uri.replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
    const { handlePayVoice, _payLegToken, _payAmountToken } = await import("@/lib/stripe-pay-voice");
    const pay = await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: "CApaySB", ...headers });
    expect(pay).toContain('paymentConnector="Stripe_Backup_Connector"');
    expect(pay).toContain('chargeAmount="150.00"');
    const res = await handlePayVoice("result", new URLSearchParams(`o=${o}&n=1&t=${_payLegToken(o, "CApaySB")}&c=15000&ca=${_payAmountToken(o, "CApaySB", 15000)}`), { AccountSid: "ACpay", CallSid: "CApaySB", Result: "success", PaymentConfirmationCode: "pi_test_phone1", PaymentCardNumber: "xxxx-xxxx-xxxx-4242", PaymentCardType: "visa" });
    expect(res).toContain("Hangup");
    const row = await order(o);
    expect(row.paidCents).toBe(15000);
    expect(row.paymentMethod).toBe("stripe");
    expect(row.stripePaymentId).toBe("pi_test_phone1");
    expect((await audit("payment.stripe_backup", o))[0].after).toMatchObject({ where: "phone", ref: "pi_test_phone1" });
    expect(h.emails.some((e) => e.subject === `Payment through the Stripe backup: order #${orderNumber(o)}, $150.00`)).toBe(true);
    // a phone refund goes back through Stripe too
    const { refundOrder } = await import("@/lib/refunds");
    await refundOrder(o, 5000, null);
    expect(new URLSearchParams(S.stripeCalls.find((c) => c.path === "/v1/refunds" && c.body.includes("pi_test_phone1"))!.body).get("amount")).toBe("5000");
    await turn(false);
  });

  it("switch Off: the Stripe keypad answers nothing (Sola only)", async () => {
    Object.assign(process.env, PAYENV);
    await setupKeys();
    await turn(false);
    const { handlePayVoice } = await import("@/lib/stripe-pay-voice");
    const { paySipUri } = await import("@/lib/phone-pay");
    const headers = Object.fromEntries([...new URL(paySipUri(123, "CAx").replace("sip:", "https://")).searchParams].map(([k, v]) => [`SipHeader_${k}`, v]));
    expect(await handlePayVoice("incoming", new URLSearchParams(), { AccountSid: "ACpay", CallSid: "CApayOff", ...headers })).toMatch(/<Response><Hangup\/><\/Response>/);
  });

  it("a card decline never switches to Stripe (only Sola's line not answering does)", async () => {
    const src = (await import("node:fs")).readFileSync("src/lib/ivr/flow.ts", "utf8");
    const at = src.indexOf("const viaStripe = await stripeBackupRoute(");
    expect(at).toBeGreaterThan(0);
    expect(src.match(/stripeBackupRoute\(/g)).toHaveLength(2); // defined once, used once: the not-answered path
    expect(src.slice(src.lastIndexOf("if (a && ctx.query.get(\"b\") === \"1\" && PHONEPAY_NOT_REACHED.includes(status))", at), at)).toContain("PHONEPAY_NOT_REACHED");
  });
});
