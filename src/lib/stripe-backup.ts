import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { decryptValue, encryptValue, last4 } from "@/lib/api-keys";
import { formEncode, StripeError } from "@/lib/stripe";

/**
 * Stripe backup for when Sola fails (Q22, Abraham, Dec 1, 2026, 11:38 PM ET). Built in full and OFF by default: Sola stays
 * the only live processor until the Owner turns "Stripe backup" on in Admin > Settings > Stripe Backup.
 *
 * - The Owner pastes the Stripe keys there (publishable key, secret key, webhook signing secret). They are stored
 *   encrypted (AES-256-GCM, the same as the API Keys page) and only their last 4 characters are ever shown.
 * - The Twilio Pay connector name (the Stripe connector set up in the Twilio console) is saved there too.
 * - Switch On and Sola fails (cannot be reached, no answer within the set seconds, or a server error; never a card
 *   decline, which keeps the existing card-retry rule):
 *     website and payment links: Stripe's secure checkout page (the card is only held first; see captureOrRelease)
 *     phone: the Twilio <Pay> keypad with the Stripe connector (the keypad lines Abraham approved Nov 13, 2026)
 * - Nobody pays twice: before any Stripe charge Sola is checked for the order (approved, or a phone try still going);
 *   a Sola sale that arrives after the Stripe backup was paid is voided in Sola (see lateSolaSaleAfterBackup).
 * - The Owner is emailed when a payment goes through the Stripe backup, and when Sola fails while the backup is Off.
 */
export const BACKUP_KEY = "stripe_backup";
export const TIMEOUT_DEFAULT = 20;
export const TIMEOUT_MIN = 5;
export const TIMEOUT_MAX = 120;

export type KeyField = "publishable" | "secret" | "webhook";
type Saved = { enc: string; last4: string; savedAt: string };
export type BackupConfig = {
  on: boolean;
  timeoutSec: number;
  /** Which Sola failures switch to Stripe (all on by default; a card decline never does). */
  onDown: boolean;
  onTimeout: boolean;
  onServerError: boolean;
  connector: string;
  keys: Partial<Record<KeyField, Saved>>;
};
export const BACKUP_DEFAULTS: BackupConfig = { on: false, timeoutSec: TIMEOUT_DEFAULT, onDown: true, onTimeout: true, onServerError: true, connector: "", keys: {} };

/** What each pasted key must look like (Stripe's own prefixes); test and live keys of one kind may not be mixed. */
export const KEY_SHAPES: Record<KeyField, RegExp> = {
  publishable: /^pk_(test|live)_[A-Za-z0-9]{10,}$/,
  secret: /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/,
  webhook: /^whsec_[A-Za-z0-9+/=]{10,}$/,
};
export const KEY_LABELS: Record<KeyField, string> = { publishable: "Publishable key", secret: "Secret key", webhook: "Webhook signing secret" };

const clampTimeout = (n: unknown) => {
  const v = Number(n);
  return Number.isInteger(v) && v >= TIMEOUT_MIN && v <= TIMEOUT_MAX ? v : TIMEOUT_DEFAULT;
};

export async function getBackup(): Promise<BackupConfig> {
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, BACKUP_KEY)).limit(1);
  const v = (r?.value ?? {}) as Partial<BackupConfig>;
  return {
    on: v.on === true,
    timeoutSec: clampTimeout(v.timeoutSec ?? TIMEOUT_DEFAULT),
    onDown: v.onDown !== false,
    onTimeout: v.onTimeout !== false,
    onServerError: v.onServerError !== false,
    connector: typeof v.connector === "string" ? v.connector : "",
    keys: v.keys && typeof v.keys === "object" ? v.keys : {},
  };
}

async function saveBackup(next: BackupConfig, userId: number | null, what: Record<string, unknown>) {
  await db
    .insert(schema.appSettings)
    .values({ key: BACKUP_KEY, value: next as never, updatedAt: new Date(), updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: next as never, updatedAt: new Date(), updatedBy: userId } });
  // never a key's value in the log: only which field changed and its last 4
  await db.insert(schema.auditLog).values({ action: "settings.stripe_backup", entityType: "settings", entityId: BACKUP_KEY, userId, after: what });
}

/** For Admin: everything except the keys' values (last 4 only). */
export async function backupView() {
  const b = await getBackup();
  const keys = Object.fromEntries((Object.keys(KEY_LABELS) as KeyField[]).map((k) => [k, b.keys[k] ? { last4: b.keys[k]!.last4, savedAt: b.keys[k]!.savedAt } : null])) as Record<KeyField, { last4: string; savedAt: string } | null>;
  return { ...b, keys, mode: await backupMode(), ready: backupReadyFrom(b).ready, missing: backupReadyFrom(b).missing };
}

export function backupReadyFrom(b: BackupConfig): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!b.keys.publishable) missing.push(KEY_LABELS.publishable);
  if (!b.keys.secret) missing.push(KEY_LABELS.secret);
  if (!b.keys.webhook) missing.push(KEY_LABELS.webhook);
  return { ready: missing.length === 0, missing };
}

/** On and complete: the switch is On and every key is saved. */
export async function backupActive(): Promise<boolean> {
  const b = await getBackup();
  return b.on && backupReadyFrom(b).ready;
}

export async function saveBackupKey(field: KeyField, value: string, userId: number | null): Promise<{ ok: true } | { error: string }> {
  const v = value.trim();
  if (!v) return { error: `Paste the ${KEY_LABELS[field].toLowerCase()} first.` };
  if (!KEY_SHAPES[field].test(v)) return { error: `That does not look like a Stripe ${KEY_LABELS[field].toLowerCase()}.` };
  const b = await getBackup();
  // test and live keys are never mixed (a test publishable key with a live secret key would fail every payment)
  const modeOf = (s: string) => (/_test_/.test(s) ? "test" : /_live_/.test(s) ? "live" : null);
  const other = field === "publishable" ? b.keys.secret : field === "secret" ? b.keys.publishable : undefined;
  if (other && modeOf(v)) {
    const otherMode = modeOf(safeDecrypt(other.enc) ?? "");
    if (otherMode && otherMode !== modeOf(v)) return { error: `This is a ${modeOf(v)} key but the saved ${field === "publishable" ? "secret" : "publishable"} key is a ${otherMode} key. Use test keys together or live keys together.` };
  }
  const saved: Saved = { enc: encryptValue(v), last4: last4(v), savedAt: new Date().toISOString() };
  await saveBackup({ ...b, keys: { ...b.keys, [field]: saved } }, userId, { saved: field, last4: saved.last4 });
  return { ok: true };
}

export async function removeBackupKey(field: KeyField, userId: number | null) {
  const b = await getBackup();
  const keys = { ...b.keys };
  delete keys[field];
  // a key removed while the switch is On turns the backup Off (it could not work without it)
  await saveBackup({ ...b, keys, on: b.on && backupReadyFrom({ ...b, keys }).ready }, userId, { removed: field });
}

export async function setBackupOn(on: boolean, userId: number | null): Promise<{ ok: true } | { error: string }> {
  const b = await getBackup();
  if (on && !backupReadyFrom(b).ready) return { error: `Stripe backup can be turned on once these are saved: ${backupReadyFrom(b).missing.join(", ")}.` };
  await saveBackup({ ...b, on }, userId, { on });
  return { ok: true };
}

export async function saveBackupOptions(o: { timeoutSec: number; onDown: boolean; onTimeout: boolean; onServerError: boolean; connector: string }, userId: number | null): Promise<{ ok: true } | { error: string }> {
  const t = Number(o.timeoutSec);
  if (!Number.isInteger(t) || t < TIMEOUT_MIN || t > TIMEOUT_MAX) return { error: `Seconds to wait for Sola must be a whole number from ${TIMEOUT_MIN} to ${TIMEOUT_MAX}.` };
  const connector = o.connector.trim();
  if (connector && !/^[A-Za-z0-9_-]{1,64}$/.test(connector)) return { error: "The connector name has letters, numbers, - and _ only (as in the Twilio console)." };
  const b = await getBackup();
  const next = { ...b, timeoutSec: t, onDown: o.onDown, onTimeout: o.onTimeout, onServerError: o.onServerError, connector };
  await saveBackup(next, userId, { timeoutSec: t, onDown: o.onDown, onTimeout: o.onTimeout, onServerError: o.onServerError, connector });
  return { ok: true };
}

function safeDecrypt(enc: string): string | null {
  try {
    return decryptValue(enc);
  } catch {
    return null;
  }
}

/** Server side only: a saved key's value (never shown or logged). */
export async function backupSecret(field: KeyField): Promise<string | null> {
  const b = await getBackup();
  return b.keys[field] ? safeDecrypt(b.keys[field]!.enc) : null;
}

/** "test" or "live" from the saved secret key, or null. */
export async function backupMode(): Promise<"test" | "live" | null> {
  const k = (await backupSecret("secret")) ?? "";
  return /_test_/.test(k) ? "test" : /_live_/.test(k) ? "live" : null;
}

/** The Twilio Pay connector for the Stripe keypad: the name saved in Admin, else Vercel's TWILIO_PAY_CONNECTOR. */
export async function backupConnector(env: Record<string, string | undefined> = process.env): Promise<string> {
  const b = await getBackup();
  return b.connector || env.TWILIO_PAY_CONNECTOR || "Stripe_Connector";
}

/** Stripe's API with the saved secret key. */
export async function backupStripeApi<T = Record<string, unknown>>(method: "GET" | "POST", path: string, params: Record<string, unknown> = {}, opts: { idempotencyKey?: string; fetcher?: typeof fetch; key?: string } = {}): Promise<T> {
  if (method === "POST") {
    // Website-First rule 4 (Admin switch, Off): a preview site never creates or captures a Stripe payment
    const pm = await import("@/lib/preview-money");
    if (await pm.previewBlocksMoney()) throw new StripeError(pm.PREVIEW_MONEY_MESSAGE);
  }
  const key = opts.key ?? (await backupSecret("secret"));
  if (!key) throw new StripeError("The Stripe secret key is not saved in Admin yet.");
  const body = formEncode(params).join("&");
  const url = `https://api.stripe.com${path}${method === "GET" && body ? `?${body}` : ""}`;
  const res = await (opts.fetcher ?? fetch)(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
    },
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } } & T;
  if (!res.ok) throw new StripeError(json.error?.message || `Stripe answered ${res.status}`, res.status, json.error?.code);
  return json;
}

/* ---------- Test connection (Admin) ---------- */

export type TestResult = { pass: boolean; reason: string };

/** Stripe: the secret key reads the account balance; the publishable key and webhook secret are saved and match its mode. */
export async function testStripeConnection(fetcher: typeof fetch = fetch): Promise<TestResult> {
  const b = await getBackup();
  const sk = await backupSecret("secret");
  if (!sk) return { pass: false, reason: "No secret key saved yet." };
  try {
    const bal = await backupStripeApi<{ livemode?: boolean }>("GET", "/v1/balance", {}, { fetcher, key: sk });
    const mode = bal.livemode ? "live" : "test";
    const pk = await backupSecret("publishable");
    if (!pk) return { pass: false, reason: `The secret key works (Stripe ${mode} mode), but no publishable key is saved yet.` };
    if (!pk.includes(`_${mode}_`)) return { pass: false, reason: `The secret key is a ${mode} key but the publishable key is not; save keys of the same mode.` };
    if (!b.keys.webhook) return { pass: false, reason: `Keys work (Stripe ${mode} mode), but the webhook signing secret is not saved yet.` };
    return { pass: true, reason: `Connected to Stripe in ${mode} mode. Keys and webhook signing secret are saved.` };
  } catch (e) {
    const err = e as StripeError & { name?: string };
    if (err.name === "TimeoutError" || err.name === "AbortError") return { pass: false, reason: "Stripe did not answer within 15 seconds." };
    if (err.status === 401) return { pass: false, reason: "Stripe did not accept the secret key (wrong or deleted key)." };
    if (err.status === 403) return { pass: false, reason: "The secret key has no permission to read the balance; use the account's secret key or a restricted key with Balance read." };
    return { pass: false, reason: `Stripe answered: ${err.message || "no answer"}.` };
  }
}

/**
 * The Twilio Pay connector: the payment subaccount answers with its keys from Vercel and a connector name is saved.
 * Twilio has no way to look up a Pay connector by name, so the name itself is confirmed by a test call (Phone > Pay).
 */
export async function testTwilioConnector(fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<TestResult> {
  const b = await getBackup();
  if (!b.connector) return { pass: false, reason: "No connector name saved yet." };
  const { PAY_ENV_NAMES } = await import("@/lib/phone-pay");
  const missing = PAY_ENV_NAMES.filter((n) => !env[n]);
  if (missing.length) return { pass: false, reason: `The payment subaccount is not set up in Vercel yet (missing ${missing.join(", ")}).` };
  try {
    const sid = env.TWILIO_PAY_ACCOUNT_SID!;
    const res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, {
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${env.TWILIO_PAY_AUTH_TOKEN}`).toString("base64")}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) return { pass: false, reason: "Twilio did not accept the payment subaccount's SID and auth token." };
    if (!res.ok) return { pass: false, reason: `Twilio answered ${res.status}.` };
    const acct = (await res.json().catch(() => ({}))) as { status?: string };
    if (acct.status && acct.status !== "active") return { pass: false, reason: `The payment subaccount is ${acct.status}, not active.` };
    return { pass: true, reason: `The payment subaccount answers and the connector "${b.connector}" is saved. Twilio confirms the connector name itself on a test call (it must match the console exactly).` };
  } catch (e) {
    const name = (e as Error).name;
    return { pass: false, reason: name === "TimeoutError" || name === "AbortError" ? "Twilio did not answer within 15 seconds." : `Twilio could not be reached: ${(e as Error).message}.` };
  }
}

/* ---------- Sola failure ---------- */

export type SolaFailure = "down" | "timeout" | "server_error";
export const FAILURE_WORDS: Record<SolaFailure, string> = { down: "Sola could not be reached", timeout: "Sola did not answer in time", server_error: "Sola answered with a server error" };

/** A fetch error or answer as a Sola failure; null = Sola works (a card decline is never a failure). */
export function solaFailureOf(r: { error?: unknown; status?: number }): SolaFailure | null {
  if (r.error) {
    const n = (r.error as Error)?.name;
    return n === "TimeoutError" || n === "AbortError" ? "timeout" : "down";
  }
  return typeof r.status === "number" && r.status >= 500 ? "server_error" : null;
}

/** Does this failure switch to Stripe under the Owner's settings? */
export const switchesFor = (b: BackupConfig, f: SolaFailure) => (f === "down" ? b.onDown : f === "timeout" ? b.onTimeout : b.onServerError);

/** Sola's secure card page answers within the set seconds? (only checked when the page name is set) */
export async function checkSolaPage(timeoutSec: number, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<SolaFailure | null> {
  const site = env.SOLA_PAYMENTSITE_NAME;
  if (!site) return null;
  try {
    const res = await fetcher(`https://secure.cardknox.com/${encodeURIComponent(site)}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutSec * 1000) });
    return solaFailureOf({ status: res.status });
  } catch (error) {
    return solaFailureOf({ error });
  }
}

/* ---------- Owner emails ---------- */

async function mailOwner(subject: string, text: string) {
  const to = config.adminEmail();
  if (!to) return;
  const { sendEmail } = await import("@/lib/notify");
  await sendEmail(to, subject, text).catch(() => null);
}

/**
 * Payments audit (Dec 4, 2026): how many minutes apart the "Sola failed" email may come, per place and kind
 * (stripeBackupAlertMinutes in All Settings, 5 to 240; 30, as before, when blank or out of range).
 */
export function solaFailedEmailMinutes(s: Record<string, unknown>): number {
  const t = String(s.stripeBackupAlertMinutes ?? "").trim();
  const n = Number(t);
  return /^\d{1,3}$/.test(t) && n >= 5 && n <= 240 ? n : 30;
}

/** Sola failed: logged every time; the Owner is emailed once per 30 minutes (editable) per place (website or phone) and kind. */
export async function solaFailed(where: "website" | "phone", failure: SolaFailure, opts: { orderId?: number | null; backupUsed: boolean }) {
  const action = `payment.sola_failed_${where}`;
  // once per 30 minutes (editable) per place and per kind (backup used or not), so turning the backup on is never left unreported
  const { getSettings } = await import("@/lib/settings");
  const minutes = solaFailedEmailMinutes((await getSettings().catch(() => ({}))) as Record<string, unknown>);
  const recent = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${action} AND after->>'backupUsed' = ${String(opts.backupUsed)} AND created_at > now() - make_interval(mins => ${minutes}::int) LIMIT 1`);
  await db.insert(schema.auditLog).values({ action, entityType: "order", entityId: opts.orderId ? String(opts.orderId) : null, after: { failure, why: FAILURE_WORDS[failure], backupUsed: opts.backupUsed } });
  if (recent.rows.length) return;
  const { orderNumber } = await import("@/lib/orders");
  const place = where === "website" ? "the website and payment links" : "card payments by phone";
  await mailOwner(
    opts.backupUsed ? `Sola failed: Stripe backup is taking payments (${where})` : `Sola failed and Stripe backup is Off (${where})`,
    `${FAILURE_WORDS[failure]} for ${place}${opts.orderId ? ` (order #${orderNumber(opts.orderId)})` : ""}.\n\n` +
      (opts.backupUsed
        ? "The Stripe backup is On, so this payment went to Stripe. You get a separate email for each payment that goes through Stripe."
        : where === "website"
          ? "Stripe backup is Off, so the customer was sent to Sola's card page as usual."
          : "Stripe backup is Off, so the caller was handled as usual (the payment line again, then the payment link).") +
      `\n\nStripe backup settings: ${config.baseUrl()}/admin/owner-settings/stripe-backup\nThis email is sent at most once every ${minutes} minutes.`,
  );
}

/** A payment went through the Stripe backup: logged and the Owner is emailed. */
export async function backupPaymentDone(orderId: number, cents: number, ref: string, where: "website" | "phone") {
  const { orderNumber } = await import("@/lib/orders");
  await db.insert(schema.auditLog).values({ action: "payment.stripe_backup", entityType: "order", entityId: String(orderId), after: { cents, ref, where } });
  await mailOwner(
    `Payment through the Stripe backup: order #${orderNumber(orderId)}, $${(cents / 100).toFixed(2)}`,
    `Order #${orderNumber(orderId)} was paid through the Stripe backup (${where === "website" ? "website or payment link" : "phone keypad"}) because Sola failed.\n\nAmount: $${(cents / 100).toFixed(2)}\nStripe payment: ${ref}\nOrder: ${config.baseUrl()}/admin/orders/${orderId}\n\nIt is recorded on the order as a Stripe payment and shows in Books and on the invoice; a refund goes back through Stripe.`,
  );
}

/** Was any day of these orders paid through the Stripe backup? */
export async function paidByBackup(orderIds: number[]): Promise<boolean> {
  if (!orderIds.length) return false;
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'payment.stripe_backup' AND entity_id IN (${sql.join(orderIds.map((i) => sql`${String(i)}`), sql`, `)}) LIMIT 1`);
  return r.rows.length > 0;
}

/* ---------- No double charge ---------- */

/**
 * Before any Stripe charge: is this order already paid, or paid or still being paid in Sola? A phone card try still open
 * (in the last 20 minutes) counts as pending; Sola's own report is read for an approved sale not recorded yet (it is
 * recorded then). Sola's report not reachable is not a reason to stop (Sola is down: that is why the backup runs).
 */
export async function solaPaidOrPending(orderId: number): Promise<"paid" | "pending" | null> {
  const { getPaymentGroup } = await import("@/lib/orders");
  const g = await getPaymentGroup(orderId);
  if (!g) return "paid";
  if (g.paid || g.due <= 0) return "paid";
  const ids = g.orders.map((d) => d.order.id);
  const open = await db
    .select({ id: schema.phonepayAttempts.id })
    .from(schema.phonepayAttempts)
    .where(and(inArray(schema.phonepayAttempts.orderId, ids), isNull(schema.phonepayAttempts.endedAt), gt(schema.phonepayAttempts.startedAt, new Date(Date.now() - 20 * 60_000))))
    .limit(1);
  if (open.length) return "pending";
  const { confirmFromSolaQuick } = await import("@/lib/sola-confirm");
  const c = await confirmFromSolaQuick(orderId, "Stripe backup: Sola checked before charging").catch(() => null);
  if (c && (c.result === "recorded" || c.result === "already_paid")) return "paid";
  const after = await getPaymentGroup(orderId);
  return !after || after.paid || after.due <= 0 ? "paid" : null;
}

/* ---------- Website and payment links: Stripe's checkout page ---------- */

/**
 * The Stripe checkout page for an order (website or payment link) when Sola failed. The card is only held
 * (capture_method=manual): it is charged after the customer finishes and Sola is checked once more (captureOrRelease).
 * The page shows the same description as the phone keypad charge ("Hup Up Attractions order #1234"); no new words.
 */
export async function createBackupCheckout(o: { orderId: number; amountCents: number; email?: string | null; token: string }, fetcher?: typeof fetch): Promise<string> {
  const { orderNumber } = await import("@/lib/orders");
  const n = orderNumber(o.orderId);
  const site = config.siteUrl();
  const s = await backupStripeApi<{ id: string; url: string }>(
    "POST",
    "/v1/checkout/sessions",
    {
      mode: "payment",
      client_reference_id: String(o.orderId),
      ...(o.email ? { customer_email: o.email } : {}),
      line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: o.amountCents, product_data: { name: `${BUSINESS_NAME} order #${n}` } } } },
      payment_intent_data: { capture_method: "manual", description: `${BUSINESS_NAME} order #${n}`, metadata: { hup_order: String(o.orderId), hup_backup: "1" } },
      metadata: { hup_order: String(o.orderId), hup_backup: "1", hup_amount: String(o.amountCents) },
      success_url: `${site}/api/stripe/backup-return?o=${o.orderId}&t=${encodeURIComponent(o.token)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/pay/${n}?t=${encodeURIComponent(o.token)}`,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // Stripe's shortest
    },
    { fetcher, idempotencyKey: `hup-backup-${o.orderId}-${o.amountCents}-${Math.floor(Date.now() / 60_000)}` },
  );
  await db.insert(schema.auditLog).values({ action: "payment.stripe_backup_checkout", entityType: "order", entityId: String(o.orderId), after: { session: s.id, cents: o.amountCents } });
  return s.url;
}

type Session = { id: string; payment_status?: string; status?: string; amount_total?: number; payment_intent?: string | { id: string } | null; metadata?: Record<string, string> | null; client_reference_id?: string | null };
type Intent = { id: string; status: string; amount: number; amount_capturable?: number; latest_charge?: string | { id: string; payment_method_details?: { card?: { last4?: string; brand?: string } } } | null };

/**
 * The customer finished Stripe's checkout page: Sola is checked for the order first. Paid or still being paid in Sola:
 * the card hold is released (nothing charged) and the Owner is told. Otherwise the held amount is charged and recorded
 * on the order exactly like a Stripe phone payment (Stripe shown as the processor; Books, invoice, refunds). Safe to run
 * twice (the return page and Stripe's notice): a payment already recorded is not counted again.
 */
export async function captureOrRelease(sessionId: string, fetcher?: typeof fetch): Promise<"paid" | "released" | "waiting" | "ignored"> {
  const s = await backupStripeApi<Session>("GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {}, { fetcher });
  if (s.metadata?.hup_backup !== "1") return "ignored";
  const orderId = Number(s.metadata?.hup_order ?? s.client_reference_id);
  const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
  if (!orderId || !piId) return "waiting";
  return oneAtATime(`stripe-backup:${piId}`, async () => {
    if ((await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.stripePaymentId, piId)).limit(1)).length) return "paid";
    const pi = await backupStripeApi<Intent>("GET", `/v1/payment_intents/${encodeURIComponent(piId)}`, { expand: { 0: "latest_charge" } }, { fetcher });
    if (pi.status === "canceled") return "released";
    if (pi.status !== "requires_capture" && pi.status !== "succeeded") return "waiting";
    const sola = pi.status === "succeeded" ? null : await solaPaidOrPending(orderId);
    if (sola) {
      await backupStripeApi("POST", `/v1/payment_intents/${encodeURIComponent(piId)}/cancel`, {}, { fetcher, idempotencyKey: `hup-backup-cancel-${piId}` });
      const { orderNumber } = await import("@/lib/orders");
      await db.insert(schema.auditLog).values({ action: "payment.stripe_backup_released", entityType: "order", entityId: String(orderId), after: { pi: piId, sola, cents: pi.amount } });
      await mailOwner(
        `Stripe backup not charged: order #${orderNumber(orderId)} was ${sola === "paid" ? "already paid" : "being paid"} in Sola`,
        `The customer finished Stripe's card page for order #${orderNumber(orderId)} ($${(pi.amount / 100).toFixed(2)}), but Sola ${sola === "paid" ? "had already approved a payment for it" : "still had a payment going for it"}. Stripe's hold on the card was released, so the customer was not charged twice.\n\nOrder: ${config.baseUrl()}/admin/orders/${orderId}`,
      );
      return "released";
    }
    const paid = pi.status === "succeeded" ? pi : await backupStripeApi<Intent>("POST", `/v1/payment_intents/${encodeURIComponent(piId)}/capture`, { expand: { 0: "latest_charge" } }, { fetcher, idempotencyKey: `hup-backup-capture-${piId}` });
    const charge = typeof paid.latest_charge === "object" ? paid.latest_charge : null;
    await recordStripePayment(orderId, paid.amount, piId, charge?.payment_method_details?.card?.last4 ?? null, charge?.payment_method_details?.card?.brand ?? null);
    await backupPaymentDone(orderId, paid.amount, piId, "website");
    return "paid";
  });
}

/** Records a Stripe payment on the order like the phone keypad does (markGroupPaid "stripe", the payment id claimed). */
export async function recordStripePayment(orderId: number, cents: number, ref: string, last4v: string | null, brand: string | null) {
  const { getPaymentGroup, markGroupPaid } = await import("@/lib/orders");
  const { recordPaymentResult, paymentReceivedNotices } = await import("@/lib/payment-result");
  const group = await getPaymentGroup(orderId);
  if (!group) return;
  const ids = group.orders.map((d) => d.order.id);
  const waitedIds = group.orders.filter((d) => ["PENDING_PAYMENT", "HOLD", "CANCELLED"].includes(d.order.status)).map((d) => d.order.id);
  const counted = await markGroupPaid(orderId, cents, "stripe", ref);
  await db.update(schema.orders).set({ stripePaymentId: ref }).where(and(inArray(schema.orders.id, ids), isNull(schema.orders.stripePaymentId)));
  const fresh = counted.some((r) => !("duplicate" in r && r.duplicate) && !("overpaid" in r && r.overpaid));
  await recordPaymentResult(ids, "approved", last4v, ref, new Date(), brand);
  if (fresh) {
    const late = await (await import("@/lib/paid-after-cutoff")).flagPhonePaidAfterCutoff(waitedIds, cents, ref, new Date());
    if (!late) await paymentReceivedNotices(orderId, cents);
  }
}

/**
 * A Sola sale arriving for an order already paid through the Stripe backup (Sola approved late): the Sola sale is voided
 * in Sola (the customer is not charged twice) and the Owner is emailed. True when it was voided; false = handle as usual
 * (recorded as a second payment, and the Owner is emailed to refund it).
 */
export async function lateSolaSaleAfterBackup(orderId: number, solaRef: string, cents: number, fetcher?: typeof fetch): Promise<boolean> {
  const { getPaymentGroup, orderNumber } = await import("@/lib/orders");
  const g = await getPaymentGroup(orderId);
  if (!g || !g.paid) return false;
  if (!(await paidByBackup(g.orders.map((d) => d.order.id)))) return false;
  const { autoSolaVoid } = await import("@/lib/sola-phonepay");
  const v = await autoSolaVoid(solaRef, fetcher, orderId).catch((e: Error) => ({ ok: false, error: e.message }));
  await db.insert(schema.auditLog).values({ action: v.ok ? "payment.sola_late_voided" : "payment.sola_late_void_failed", entityType: "order", entityId: String(orderId), after: { solaRef, cents, error: v.ok ? null : v.error } });
  await mailOwner(
    v.ok ? `Late Sola payment voided: order #${orderNumber(orderId)} was paid through the Stripe backup` : `Late Sola payment could not be voided: order #${orderNumber(orderId)}`,
    v.ok
      ? `Sola approved $${(cents / 100).toFixed(2)} (reference ${solaRef}) on order #${orderNumber(orderId)} after it was already paid through the Stripe backup. The Sola sale was voided, so the customer is charged once (by Stripe).\n\nOrder: ${config.baseUrl()}/admin/orders/${orderId}`
      : `Sola approved $${(cents / 100).toFixed(2)} (reference ${solaRef}) on order #${orderNumber(orderId)} after it was already paid through the Stripe backup, and the void in Sola did not go through (${v.error ?? "no answer"}). It is recorded as a second payment: please refund one of the two.\n\nOrder: ${config.baseUrl()}/admin/orders/${orderId}`,
  );
  return v.ok;
}

/** One at a time per key (a short lock row in app_settings, as stripe-ops does). */
async function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const k = `lock:${key}`;
  for (let i = 0; i < 100; i++) {
    const got = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${k}, '"locked"'::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - interval '30 seconds' RETURNING key`);
    if (got.rows.length) {
      try {
        return await fn();
      } finally {
        await db.execute(sql`DELETE FROM app_settings WHERE key = ${k}`);
      }
    }
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error(`Busy: ${key}`);
}
