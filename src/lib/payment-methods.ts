/**
 * Payment methods as one list (new plan item 59, Abraham, Dec 2, 2026, 1:34 AM ET: "If a new way to pay comes out, I
 * should have an option to add a new pay option"): General settings > Payment Methods. Add, Edit, Remove, Reorder,
 * On/Off, and where each one shows: the phone line, New booking, the payment link page, and Bookkeeping (the order
 * page's "Record a payment" and the books).
 *
 * Today's methods are on the list from the start, exactly as they work now. A new method is manual: paid outside the
 * system (for example Zelle with instructions) and marked paid by hand on the order; it is recorded as "other" with
 * its name. Showing a method on the phone, New booking or the payment link page, and the books' own method list,
 * need those screens changed: such a placement is marked "Needs Claude to connect" until it is.
 * With nothing changed in Admin (the setting empty), every screen is exactly as today.
 */
export type Placement = "phone" | "newBooking" | "payLink" | "bookkeeping";
export const PLACEMENTS: Placement[] = ["phone", "newBooking", "payLink", "bookkeeping"];
export const PLACEMENT_LABEL: Record<Placement, string> = { phone: "Phone Line", newBooking: "New Booking", payLink: "Payment Link Page", bookkeeping: "Bookkeeping (Record a Payment)" };
export const NEEDS_CLAUDE = "Needs Claude to connect";

export type PayMethod = {
  /** cash, check, zelle, sola, other, card_link, sola_phonepay, stripe_phone: built in; m...: the Owner's own (manual). */
  key: string;
  name: string;
  on: boolean;
  builtIn: boolean;
  shows: Placement[];
  /** Manual methods: how the customer pays (Admin only for now; customer wording needs Abraham's OK). */
  instructions: string;
};

/**
 * Today's methods and where they show now. The record key is what "Record a payment" stores. The phone, New booking and
 * payment link placements of the built-in card methods are set by their own switches (Sola PhonePay, Stripe backup,
 * payment link settings): the ticks here show them but do not change them.
 */
export const BUILT_IN: PayMethod[] = [
  { key: "card_link", name: "Card by Payment Link (Sola)", on: true, builtIn: true, shows: ["phone", "newBooking", "payLink"], instructions: "" },
  { key: "sola_phonepay", name: "Card by Phone (Sola PhonePay)", on: true, builtIn: true, shows: ["phone"], instructions: "" },
  { key: "stripe_phone", name: "Card by Phone (Stripe Backup)", on: true, builtIn: true, shows: ["phone"], instructions: "" },
  { key: "cash", name: "Cash", on: true, builtIn: true, shows: ["bookkeeping"], instructions: "" },
  { key: "check", name: "Check", on: true, builtIn: true, shows: ["bookkeeping"], instructions: "" },
  { key: "zelle", name: "Zelle", on: true, builtIn: true, shows: ["bookkeeping"], instructions: "" },
  { key: "sola", name: "Card (Sola)", on: true, builtIn: true, shows: ["bookkeeping"], instructions: "" },
  { key: "other", name: "Other", on: true, builtIn: true, shows: ["bookkeeping"], instructions: "" },
];
/** The methods "Record a payment" on the order page records (built in). */
export const RECORD_KEYS = ["cash", "check", "zelle", "sola", "other"];

/** Which placements actually follow this list today (the rest say "Needs Claude to connect"). */
export function connected(m: Pick<PayMethod, "key" | "builtIn">, p: Placement): boolean {
  if (p === "bookkeeping") return !m.builtIn || RECORD_KEYS.includes(m.key);
  if (p === "payLink") return !m.builtIn; // payments audit: your own methods' "How to pay" on the link (behind its switch)
  return false;
}

/**
 * Payments audit (Dec 2, 2026): your own paid-by-hand methods shown on the payment link, with their "How to pay" words.
 * Only methods that are on, tick Payment Link and have words; nothing at all unless the Owner's switch
 * (payLinkOwnMethodsOn, off to start) is on: the words are new customer wording, so turning it on is Abraham's OK.
 */
export function payLinkMethods(s: { paymentMethodList?: unknown; payLinkOwnMethodsOn?: unknown; hideCashInstructions?: unknown; cashPerOrderOn?: unknown }, order: { cashHidden?: boolean | null } = {}): PayMethod[] {
  if (!(s.payLinkOwnMethodsOn === true || s.payLinkOwnMethodsOn === "true")) return [];
  // Payments A86 (Dec 3, 2026): "Hide Cash Payment Instructions" (Off = today) leaves out any cash method and its words;
  // A85 (cashPerOrderOn, Off = as today): also for one order the staff marked
  const hideCash = s.hideCashInstructions === true || s.hideCashInstructions === "true" || ((s.cashPerOrderOn === true || s.cashPerOrderOn === "true") && order.cashHidden === true);
  return parseMethods(s.paymentMethodList).filter((m) => !m.builtIn && m.on && m.shows.includes("payLink") && m.instructions.trim() && !(hideCash && isCashMethod(m)));
}

/** A method that is cash, by its key or its name ("Cash", "Cash on Delivery", "cash at pickup"). */
export function isCashMethod(m: { key: string; name: string }): boolean {
  return m.key === "cash" || /\bcash\b/i.test(m.name);
}

export const PAY_LINK_TITLE_DEFAULT = "Other Ways to Pay";

export function parseMethods(raw: unknown): PayMethod[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : null;
    } catch {
      v = null;
    }
  }
  if (!Array.isArray(v)) return BUILT_IN.map((m) => ({ ...m, shows: [...m.shows] }));
  const out: PayMethod[] = [];
  for (const x of v) {
    const r = (x ?? {}) as Record<string, unknown>;
    const key = String(r.key ?? "");
    const base = BUILT_IN.find((b) => b.key === key);
    if (!base && !/^m[a-z0-9]{1,30}$/.test(key)) continue;
    if (out.some((o) => o.key === key)) continue;
    const name = String(r.name ?? base?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) continue;
    out.push({
      key,
      name,
      on: r.on !== false,
      builtIn: Boolean(base),
      shows: Array.isArray(r.shows) ? PLACEMENTS.filter((p) => (r.shows as unknown[]).includes(p)) : [...(base?.shows ?? [])],
      instructions: base ? "" : String(r.instructions ?? "").replace(/\s+/g, " ").trim().slice(0, 500),
    });
  }
  // a built-in method is never lost: one missing from a saved list comes back at the end, turned off
  for (const b of BUILT_IN) if (!out.some((o) => o.key === b.key)) out.push({ ...b, shows: [...b.shows], on: false });
  return out;
}

/** The options for the order page's "Record a payment": the methods that are on and show in Bookkeeping. */
// Website-First p7 (Dec 3, 2026): `bank` (the Admin switch offlineBankTransferOn, Off = today) adds Bank Transfer, booked
// as "bank" (the books' own method). Without it the list and what is recorded are exactly as before.
export function recordOptions(list: PayMethod[], opts: { bank?: boolean } = {}): { value: string; label: string }[] {
  const out = list.filter((m) => m.on && m.shows.includes("bookkeeping") && connected(m, "bookkeeping")).map((m) => ({ value: m.key, label: m.name }));
  if (opts.bank) {
    const at = out.findIndex((o) => o.value === "other");
    out.splice(at < 0 ? out.length : at, 0, { value: "bank", label: "Bank Transfer" });
  }
  return out;
}

/** What "Record a payment" stores for a method key: built-ins as they are, the Owner's own as "other" (with its name). */
export function recordAs(key: string, list: PayMethod[], opts: { bank?: boolean } = {}): { method: string; name: string } | null {
  if (key === "bank" && opts.bank) return { method: "bank", name: "Bank Transfer" };
  const m = list.find((x) => x.key === key && x.on && x.shows.includes("bookkeeping"));
  if (!m) return null;
  if (m.builtIn) return RECORD_KEYS.includes(m.key) ? { method: m.key, name: m.name } : null;
  return { method: "other", name: m.name };
}

/** One method from the Admin form (a built-in keeps its key; only its name, shows and On change). */
export function methodFromForm(get: (k: string) => string, getAll: (k: string) => string[], key: string, builtIn: boolean): { method: PayMethod } | { errors: string[] } {
  const errors: string[] = [];
  const name = get("name").replace(/\s+/g, " ").trim();
  if (!name) errors.push("Give the method a name");
  if (name.length > 60) errors.push("Keep the name to 60 characters or fewer");
  const method: PayMethod = { key, name: name.slice(0, 60), on: get("on") === "on", builtIn, shows: PLACEMENTS.filter((p) => getAll("shows").includes(p)), instructions: builtIn ? "" : get("instructions").replace(/\s+/g, " ").trim().slice(0, 500) };
  return errors.length ? { errors } : { method };
}
