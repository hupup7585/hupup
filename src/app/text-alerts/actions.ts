"use server";

import { headers } from "next/headers";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import { sendMessage } from "@/lib/sms";
import { ConsentBlockedError, TRANSACTIONAL_CONFIRMATION_SMS, consentState, recordConsent } from "@/lib/sms-consent";
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";
import { smsSignupNotActive, webConsentCopy } from "@/lib/sms-terms-v2";

export type SignUpState = {
  ok?: boolean;
  error?: string;
  stopped?: boolean;
  promo?: boolean;
  orders?: boolean;
  alreadyPromo?: boolean;
  /** Step 2 of the phone check: a code was texted to this number (shown as typed digits, e.g. "(845) 555-1234") */
  codeSent?: boolean;
  phone?: string;
  /** Signed up after the right code (the page then shows Abraham's line); false = today's one-step sign-up */
  verified?: boolean;
  /** Decided item W18 (YES way, off by default): a text asked for YES; the page shows the Owner's approved line */
  yesAsked?: boolean;
  message?: string;
};

const MAX_PER_PHONE_PER_DAY = 6; // 3 sign-ups x 2 boxes
const MAX_PER_IP_PER_DAY = 20;
const WEB_PROMO_REQUEST = "sms.web_promo_request";

/** Preview builds share the production database: never create real consent records from the preview site. */
export async function signUpsDisabledReason(): Promise<string | null> {
  if (process.env.VERCEL_ENV === "preview" && process.env.ALLOW_PREVIEW_DB_WRITES !== "1") {
    return "This is the preview site, so sign-ups are turned off here and no consent is recorded.";
  }
  return null;
}

const shownPhone = (e164: string) => `(${e164.slice(2, 5)}) ${e164.slice(5, 8)}-${e164.slice(8)}`;

/**
 * Step 1 (phone check, Abraham, Nov 30, 2026, 10:14 PM ET): the form is checked and a 6-digit code is texted to the
 * number. Nothing is signed up yet: no consent record, no confirmation text, no offers (only a pending row for 10
 * minutes). The sign-up happens in verifySignUpCode once the right code is typed.
 */
async function signUpForTextsInner(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  // honeypot: bots fill hidden fields; they see the code step, and nothing is sent or saved
  if (String(form.get("company") || "")) return { codeSent: true, phone: "" };
  // Extra check E2 (Nov 27, 2026): US and Canadian numbers only (+1 and 10 digits), as the message says; a "+44..."
  // or other international number is refused, so nobody can make the site text numbers abroad
  const phone = toE164(String(form.get("phone") || ""));
  // Deep check Nov 30 03:00 Z31: a real North American number (area code and exchange never start with 0 or 1)
  if (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return { error: "Please enter a valid 10-digit US or Canadian mobile number." };
  const orders = form.get("transactional") === "on";
  const promo = form.get("marketing") === "on";
  if (!orders && !promo) return { error: "Please check at least one box to sign up." };
  // SMS v3: the time zone is optional (without it, promos go out only when both the area-code zone and Eastern Time allow)

  const disabled = await signUpsDisabledReason();
  if (disabled) return { error: disabled };
  // Extra check E10 (Nov 27, 2026): while the button shows "Not active yet", a direct post records nothing either
  const notActive = smsSignupNotActive();
  if (notActive) return { error: notActive };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || null;
  const userAgent = h.get("user-agent")?.slice(0, 500) ?? null;
  // Deep check Nov 30 03:00 Z14: the homepage "Stay Informed" form posts here too; its consent record names the homepage
  const pageUrl = `${config.siteUrl()}${form.get("source") === "/" ? "/" : "/text-alerts"}`; // the page the customer saw

  // Deep check W-14: the website's daily text limit for the whole business (0 = none, as today)
  if (await (await import("@/lib/website-text-cap")).websiteTextCapReached()) return { error: "Too many sign-ups right now. Please try again tomorrow or call us." };
  // Decided item W18 (off by default): the YES way, once the Owner picked it and approved its two lines of words
  const yesWay = await (await import("@/lib/signup-yes")).yesModeNow();
  if (yesWay) {
    const { numberStopped } = await import("@/lib/sms-consent");
    if (await numberStopped(phone)) return { stopped: true };
    const { createYesPending, endYesPending } = await import("@/lib/signup-yes");
    const made = await createYesPending({ phone, ip, userAgent, orders, promo, firstName: String(form.get("firstName") || "").trim(), pageUrl });
    if (made === "limit") return { error: "Too many sign-ups right now. Please try again tomorrow or call us." };
    const r = await sendMessage({ to: phone, body: yesWay.ask, kind: "system", event: "signup_yes_ask", log: false });
    if (!r.sent && (r.blocked || r.error)) {
      await endYesPending(made);
      if (r.blocked === "opted_out") return { stopped: true };
      return { error: "We could not text this number. Please check the number or call us." };
    }
    return { yesAsked: true, message: yesWay.pageLine, phone: shownPhone(phone) };
  }
  // Until Abraham approves the code box words, the live site keeps today's one-step sign-up (as before Nov 30, 10:14 PM)
  if (!(await (await import("@/lib/signup-code-mode")).signupCodeOn())) { // WB-34: or the Owner turned the check on
    const boxes = (orders ? 1 : 0) + (promo ? 1 : 0);
    const claimId = await claimSignUp(phone, ip, userAgent, boxes);
    if (claimId === null) return { error: "Too many sign-ups right now. Please try again tomorrow or call us." };
    try {
      return await finishSignUp(String(form.get("firstName") || ""), claimId, { phone, ip, userAgent, pageUrl, orders, promo, verified: false });
    } finally {
      await db.update(schema.auditLog).set({ after: { pending: false, boxes } }).where(eq(schema.auditLog.id, claimId));
    }
  }

  // A number that replied STOP gets no code (only START and YES lift a STOP): the page says so, as before
  const { numberStopped } = await import("@/lib/sms-consent");
  if (await numberStopped(phone)) return { stopped: true };

  const { createSignUpCode, endSignUpCode, signupCodeSms } = await import("@/lib/signup-code");
  const SIGNUP_CODE_WORDS = await (await import("@/lib/signup-code-mode")).codeWordsNow(); // WB-34: draft or own words
  const firstName = String(form.get("firstName") || "").trim().slice(0, 60);
  const made = await createSignUpCode({ phone, ip, userAgent, orders, promo, firstName, pageUrl });
  if (made === "limit") return { error: SIGNUP_CODE_WORDS.tooManyCodes };
  const r = await sendMessage({ to: phone, body: signupCodeSms(made.code), kind: "system", event: "signup_code", log: false });
  if (!r.sent && (r.blocked || r.error)) {
    await endSignUpCode(made.id);
    if (r.blocked === "opted_out") return { stopped: true };
    return { error: SIGNUP_CODE_WORDS.notSent };
  }
  return { codeSent: true, phone: shownPhone(phone) };
}

/**
 * Step 2: the code typed on the page. Only the right code (the newest one for the number, within 10 minutes, fewer than
 * 5 wrong tries) signs the number up, with the boxes, page and internet address from step 1, and the consent record
 * says "verified by code". Then the usual approved confirmation texts go out.
 */
async function verifySignUpCodeInner(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  if (String(form.get("company") || "")) return { codeSent: true, phone: "", error: undefined };
  const { checkSignUpCode } = await import("@/lib/signup-code");
  const { codeWordsNow, signupCodeOn } = await import("@/lib/signup-code-mode");
  const SIGNUP_CODE_WORDS = await codeWordsNow(); // WB-34
  const digits = String(form.get("phone") || "").replace(/\D/g, "");
  const phone = toE164(digits);
  const shown = phone && /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone) ? shownPhone(phone) : "";
  if (!phone || !shown) return { error: SIGNUP_CODE_WORDS.expired };
  const disabled = await signUpsDisabledReason();
  if (disabled) return { error: disabled };
  // as step 1 (extra check E10): while sign-ups say "Not active yet", a direct post of a code records nothing either
  const notActive = smsSignupNotActive();
  if (notActive) return { error: notActive };
  if (!(await signupCodeOn())) return {}; // the code check is not on (live site, words not approved yet): nothing saved
  const checked = await checkSignUpCode(phone, String(form.get("code") || ""));
  if (!checked.ok) {
    const msg = checked.reason === "wrong" ? SIGNUP_CODE_WORDS.wrong : checked.reason === "too_many_tries" ? SIGNUP_CODE_WORDS.tooManyTries : SIGNUP_CODE_WORDS.expired;
    return { codeSent: checked.reason === "wrong", phone: shown, error: msg };
  }
  const { orders, promo, firstName, pageUrl } = checked.pending;
  const { ip, userAgent } = checked;
  // Deep check 14:58 V31 (Nov 29, 2026): the limits are counted and this sign-up is written down as "pending" under a
  // lock on the number and the internet address, so many sign-ups at the same moment can't all pass the count before
  // any of them is saved (as the catalog boxes, V1). A pending sign-up counts its boxes until it is finished.
  const boxes = (orders ? 1 : 0) + (promo ? 1 : 0);
  const claimId = await claimSignUp(phone, ip, userAgent, boxes);
  if (claimId === null) return { error: "Too many sign-ups right now. Please try again tomorrow or call us." };
  try {
    return await finishSignUp(firstName, claimId, { phone, ip, userAgent, pageUrl, orders, promo, verified: true });
  } finally {
    await db.update(schema.auditLog).set({ after: { pending: false, boxes } }).where(eq(schema.auditLog.id, claimId));
  }
}

const SIGNUP_CLAIM = "sms.web_signup_claim";

/** The limits, counted under the locks; returns the pending row's id, or null when a limit is reached. */
async function claimSignUp(phone: string, ip: string | null, userAgent: string | null, boxes: number): Promise<number | null> {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"text-alerts-phone:" + phone}))`);
    if (ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"text-alerts-ip:" + ip}))`);
    const count = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.smsConsents)
            .where(and(eq(schema.smsConsents.source, "web"), gt(schema.smsConsents.createdAt, since), cond))
        )[0]?.n ?? 0,
      );
    // Extra check E1 (Nov 27, 2026): a promo-box request (SMS v3 writes no consent row until YES) counts toward the same
    // limits, from its own log row, so the promo box alone can't be used to text many numbers
    const promoCount = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.auditLog)
            .where(and(eq(schema.auditLog.action, WEB_PROMO_REQUEST), gt(schema.auditLog.createdAt, since), cond))
        )[0]?.n ?? 0,
      );
    // sign-ups still being handled (their rows are not written yet): each counts its boxes
    const pending = async (cond: ReturnType<typeof eq>) =>
      Number(
        (
          await tx
            .select({ n: sql<number>`coalesce(sum((${schema.auditLog.after}->>'boxes')::int), 0)` })
            .from(schema.auditLog)
            .where(and(eq(schema.auditLog.action, SIGNUP_CLAIM), gt(schema.auditLog.createdAt, since), sql`${schema.auditLog.after}->>'pending' = 'true'`, cond))
        )[0]?.n ?? 0,
      );
    const byPhone = (await count(eq(schema.smsConsents.phone, phone))) + (await promoCount(eq(schema.auditLog.entityId, phone))) + (await pending(eq(schema.auditLog.entityId, phone)));
    const byIp = ip ? (await count(eq(schema.smsConsents.ip, ip))) + (await promoCount(eq(schema.auditLog.ip, ip))) + (await pending(eq(schema.auditLog.ip, ip))) : 0;
    if (byPhone >= MAX_PER_PHONE_PER_DAY || byIp >= MAX_PER_IP_PER_DAY) return null;
    const [row] = await tx.insert(schema.auditLog).values({ action: SIGNUP_CLAIM, entityType: "phone", entityId: phone, ip, userAgent, after: { pending: true, boxes } }).returning({ id: schema.auditLog.id });
    return row.id;
  });
}

async function finishSignUp(firstNameIn: string, claimId: number, x: { phone: string; ip: string | null; userAgent: string | null; pageUrl: string; orders: boolean; promo: boolean; verified: boolean; verifiedBy?: "code" | "yes" }): Promise<SignUpState> {
  const { phone, ip, userAgent, pageUrl, orders, promo, verified } = x;
  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (customer?.smsOptOut) return { stopped: true };
  // Decision D18: a number already signed up for promotional texts is told so (Abraham's words) and gets no text for the
  // promotions box: no YES request, no second confirmation. The order texts box, if also checked, goes on as usual.
  // Phone check (Nov 30, 2026): a number on the list only through a website box saved without the code is not "already
  // signed up": this proven sign-up is recorded (the confirmation text still goes only once per number, Z7)
  // (only once the code check runs: until then the live site treats every sign-up as today, D18 line included)
  const { unprovenWebPromo } = await import("@/lib/signup-code");
  const codeOn = await (await import("@/lib/signup-code-mode")).signupCodeOn(); // WB-34
  const alreadyPromo = promo && Boolean(customer?.marketingOptIn) && !(codeOn && (await unprovenWebPromo(phone)));
  if (alreadyPromo && !orders) return { ok: true, alreadyPromo: true, verified };
  const promoNew = promo && !alreadyPromo;

  const copy = webConsentCopy();
  // Deep check W-01: the promotions box's words and version as shown now (the Owner's approved words once switched on)
  const webPromo = await (await import("@/lib/website-promo-consent")).websitePromoConsent();
  // Phone check (Nov 30, 2026): the record says the number was proven by the code texted to it
  const base = { phone, source: "web" as const, method: "checkbox" as const, wordingVersion: copy.version, response: verified ? (x.verifiedBy === "yes" ? "checked; verified by YES reply" : "checked; verified by code") : "checked", ip, userAgent, pageUrl };
  let customerId = customer?.id;
  // Deep check Nov 30 06:00 A11: a number already signed up for order texts (its latest order-texts record is a sign-up)
  // does not get the order-texts confirmation again, so the form can't be used to text anyone's number over and over.
  // A number that stopped and signs up again still gets it. (Whether it is only ever the first time: decision 68.)
  const ordersAlreadyOn = orders && (await consentState(phone)).transactional?.action === "opt_in";
  // Deep check Nov 29 08:58 D14: after STOP then JOIN (promotions back on, order texts still stopped) the order box is
  // refused by the consent rule (only START then YES lifts a STOP): the page says so instead of an error page.
  // Decision 17 (Abraham, Nov 29, 2026, 10:53 PM ET): a WEBSITE promotions sign-up is enrolled right away, with no YES
  // reply, and gets one confirmation text in his exact words. The phone key, staff sign-ups and START keep the YES step.
  // Phone check (Nov 30, 2026): the consent records and the end of this sign-up's "pending" claim are saved together, so
  // the day limits never count one sign-up twice (as its record and as still pending) while its texts go out.
  try {
    customerId = await db.transaction(async (tx) => {
      let id = customerId;
      if (orders) id = await recordConsent({ ...base, scope: "transactional", action: "opt_in", wording: copy.transactional }, tx);
      if (promoNew) id = await recordConsent({ ...base, wordingVersion: webPromo.version, scope: "marketing", action: "opt_in", wording: webPromo.marketing }, tx);
      await tx.update(schema.auditLog).set({ after: { pending: false, boxes: (orders ? 1 : 0) + (promo ? 1 : 0) } }).where(eq(schema.auditLog.id, claimId));
      return id;
    });
  } catch (e) {
    if (e instanceof ConsentBlockedError) return { stopped: true };
    throw e;
  }

  const firstName = firstNameIn.trim().slice(0, 60);
  if (firstName && customerId && !customer?.name) await db.update(schema.customers).set({ name: firstName }).where(eq(schema.customers.id, customerId));

  // One confirmation text per program joined (non-promotional).
  if (orders && !ordersAlreadyOn) await sendMessage({ to: phone, body: TRANSACTIONAL_CONFIRMATION_SMS, kind: "system", event: "consent_confirmation", customerId });
  // Abraham, Nov 30, 2026, 12:31 AM ET (deep check 03:00 Z7): the sign-up confirmation goes out only the first time a
  // number ever signs up (website, JOIN or START), kept per number for good
  // WB-45: today the Admin switch covers JOIN / START texts and the phone line, and website sign-ups always get the text;
  // "all" makes the switch cover the website too
  const { gotSeasonalJoinConfirm, markSeasonalConfirmSent, withSeasonalConfirmClaim, websiteJoinConfirmOn } = await import("@/lib/seasonal-confirm");
  if (promoNew && (await websiteJoinConfirmOn())) {
    // deep check Nov 30 11:58 B24: under the per-number claim JOIN uses, so two sign-ups at once send one text
    await withSeasonalConfirmClaim(phone, async () => {
      // W20 (decided items): the Owner can send it on every re-join (off = the first time ever only, today)
      const every = (await import("@/lib/decided-alternatives")).confirmEveryJoin((await (await import("@/lib/settings")).getSettings()) as never);
      if (!every && (await gotSeasonalJoinConfirm(phone))) return;
      const r = await sendMessage({ to: phone, body: WEBSITE_PROMO_SIGNED_UP_SMS, kind: "system", event: "consent_confirmation", customerId });
      if (r.sent) await markSeasonalConfirmSent(phone);
    });
  }
  await (await import("@/lib/site-visits")).countVisit("signup"); // deep check W-09 (Off by default)
  return { ok: true, orders, promo: promoNew, alreadyPromo, verified };
}

/** WB-46: on a failure, the line chosen in Admin (default: as today). */
export async function signUpForTexts(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => signUpForTextsInner(_prev, form), (line): SignUpState => ({ error: line }));
}

/** WB-46: on a failure, the line chosen in Admin (default: as today). */
export async function verifySignUpCode(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  const { withDownLine } = await import("@/lib/form-down-line");
  return withDownLine(() => verifySignUpCodeInner(_prev, form), (line): SignUpState => ({ error: line }));
}

/**
 * Decided item W18 (YES way, off by default): finishes a website sign-up after its YES reply. Called only by the
 * incoming text handler (signup-yes.ts), with a token signed by the server for this number and this ask; anything else
 * is refused. Each ask finishes once.
 */
export async function finishSignUpAfterYes(phone: string, id: number, token: string): Promise<boolean> {
  const y = await import("@/lib/signup-yes");
  const want = y.yesToken(phone, id);
  if (typeof token !== "string" || token.length !== want.length || token !== want) return false;
  const rows = await db
    .update(schema.auditLog)
    .set({ after: sql`jsonb_set(${schema.auditLog.after}, '{status}', '"finished"')` })
    .where(and(eq(schema.auditLog.id, id), eq(schema.auditLog.action, y.SIGNUP_YES_ACTION), eq(schema.auditLog.entityId, phone), sql`${schema.auditLog.after}->>'status' = 'confirmed'`))
    .returning({ after: schema.auditLog.after });
  const p = rows[0]?.after as import("@/lib/signup-yes").YesPending | undefined;
  if (!p) return false;
  const boxes = (p.orders ? 1 : 0) + (p.promo ? 1 : 0);
  const claimId = await claimSignUp(phone, p.ip, p.userAgent, boxes);
  if (claimId === null) return false;
  try {
    const r = await finishSignUp(p.firstName, claimId, { phone, ip: p.ip, userAgent: p.userAgent, pageUrl: p.pageUrl, orders: p.orders, promo: p.promo, verified: true, verifiedBy: "yes" });
    return Boolean(r.ok);
  } finally {
    await db.update(schema.auditLog).set({ after: { pending: false, boxes } }).where(eq(schema.auditLog.id, claimId));
  }
}
