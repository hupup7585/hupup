"use client";

import { categoryKind, isMazeRole, laserRole, parseItemTypes, missingRequiredAddOns } from "@/lib/item-types";
import { POS_PAY_CHOICES } from "@/lib/pos-pay-choices";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import TextConsentBoxes from "@/components/TextConsentBoxes";
import { availabilityFor, createBookingAction, type PosResult , calendarFor, checkDateFor, type CalendarDay, type DateCheck, quoteAction, alternativesFor, directorySuggestAction, type DirectoryHit, savedAddressAction } from "./actions";
import type { BookingQuote } from "@/lib/order-pricing";
import DualDate, { HebrewDay } from "@/components/DualDate";
import { englishDate } from "@/lib/dual-date";
import { DELIVERY_WINDOW, PICKUP_BY } from "@/lib/rental-days";
import MonthCalendar from "./MonthCalendar";
import { itemDisplayName } from "@/lib/item-name";
import { fillFromDirectory } from "@/lib/pos-directory-fill";
import { orderPath } from "@/lib/order-path";
import { amountPrefill } from "@/lib/pos-amount";
import { posBlockedReason } from "@/lib/pos-blocked";
import CardPaymentWatcher from "@/components/staff/CardPaymentWatcher";
import BillingAddressBoxes from "@/components/staff/BillingAddressBoxes";
import type { BillingInput } from "@/lib/billing-address";
import { EXEMPT_DETAILS as TAX_EXEMPT_DETAILS, EXEMPT_EXPLAIN as TAX_EXEMPT_EXPLAIN } from "@/lib/tax-exempt-words";
import type { EditPrefill } from "@/lib/edit-order";
import type { QuoteForm } from "@/lib/pos-quotes";
import type { CopySeed } from "@/lib/order-copy";
import { saveQuoteAction, type SaveQuoteResult } from "./quote-actions";
import { availabilityForEdit, editOrderAction, type EditResult } from "./edit-actions";
import EditMoneyPanel from "./EditMoneyPanel";
import Segmented from "@/components/Segmented";
import { readBackLines } from "@/lib/read-back";

type P = { id: number; categoryId: number; name: string; priceCents: number; quantity: number };

/** Jumping balloon categories (the phone's rule) and the ocean balls group (Abraham, Nov 19, 2026). */
const BALLOON = /balloon|bounce|jump|inflatable(?!.*maze)/i;
const OCEAN = /^ocean balls$/i;

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const phoneShown = (e164: string | null) => {
  const d = (e164 ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : e164 ?? "";
};

/** The biggest certificate file sent inside the New booking request (base64 adds a third; the limit is 4.5 MB). */
export const POS_EXEMPT_FILE_MAX = 3 * 1024 * 1024;

export default function PosForm(props: {
  /** Setup (Abraham, Dec 1, 2026): the Owner's Setup service name and price ("Setup $50.00"); null = not offered. */
  setup?: { name: string; firstCents: number; additionalCents: number | null } | null;
  /** New booking's words in the Owner's words (Settings > Wording, New booking words), from the page. */
  words?: Record<string, string>;
  /** The payment choices the Owner switched off (settings plan, step 4); they are not shown. */
  payChoicesOff?: string[];
  /** Item photos in the item picker (the Owner's switch posItemPhotosOn; off: no photo and no empty photo box). */
  showPhotos?: boolean;
  /** Decided item A18: "full" (photo, Category - Item, price; the decision), "nameOnly" (the item's own name) or "list" (one short line per item, no photo). */
  pickerStyle?: "full" | "nameOnly" | "list";
  /** The size of the "N available" number (the Owner's setting posAvailableSize; large as before). */
  availableSize?: "large" | "medium" | "small";
  /** Main proof 4, A259: the sub-rent extra units this person may book beyond stock (overbookingMode; none = today). */
  subRent?: Record<number, number>;
  today: string;
  initialDate: string;
  initialProduct: number | null;
  categories: { id: number; name: string }[];
  photos?: Record<number, string | null>;
  /** The plain-English explanation of Put on hold (src/lib/staff-hold.ts) */
  holdExplain?: string;
  /** Catalog > Item types (Admin handoff Phase 4): the Owner's explicit types; empty = worked out from the names as before */
  itemTypes?: string;
  /** Catalog "Only with a maze" for laser tag add-on packs (Payments item 52): On (true, the default) = as today */
  addonsMazeOnly?: boolean;
  products: P[];
  /** Item 42: Delivery settings > Rental days (default today's 9:00 AM – 12:00 PM and 9:00 AM) */
  rentalTimes?: { window: string; pickupBy: string };
  /** Ask how the customer accepted the Terms (off on the live site until the final Terms are in) */
  askTerms?: boolean;
  consent?: { transactionalText: string; marketingText: string; smsNumber: string };
  /** Thursday to Sunday offer is on (Owner switch) */
  offerThuSun?: boolean;
  /** Month calendar date picker (preview only until Abraham approves the screenshot) */
  monthCalendar?: boolean;
  /** decided item A17 (both Off): whole months in the calendar; the Owner may pick a past day (logged) */
  monthView?: boolean;
  pastOk?: boolean;
  /**
   * Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): the same first page, filled in with this order; Save changes this
   * order (same number). The Terms, text consent, tax exempt and payment parts belong to the order page and are hidden.
   */
  edit?: EditPrefill & { isOwner: boolean; homeAddress: string | null };
  /** New plan WF-4.4-9: Book It first shows the order to read back to the customer, with a Confirmed tick (switch posReadBackOn) */
  readBack?: boolean;
  /** New plan WF-4.4-5: a Show Other Options button under items with none free (switch posAlternativesOn) */
  alternatives?: boolean;
  /** New plan WF-4.4-7 / WF-4.4-8: Save as Quote (switch posQuotesOn); a saved quote opened again fills the form */
  quotes?: { prefill: { quoteId: number; version: number; form: QuoteForm } | null };
  /** New plan A293 / A294: a new booking filled from an old order's chosen parts, or from an order template (no date) */
  copy?: CopySeed | null;
  /** New plan A458: the Setup Surface list (switch surfaceAccessoriesOn; absent = no list, as today) and the order's saved surface */
  surfaces?: { options: { value: string; label: string }[]; initial: string };
}) {
  const edit = props.edit;
  const qp = !edit ? (props.quotes?.prefill ?? null) : null;
  const cs = !edit && !qp ? (props.copy ?? null) : null;
  // Book It fix (Dec 2, 2026): effects follow values, not objects, so a page refresh (new props) never restarts them
  const editId = edit?.orderId ?? null;
  const setupKey = props.setup ? JSON.stringify(props.setup) : "";
  const [date, setDate] = useState(edit?.date ?? qp?.form.date ?? props.initialDate);
  const [avail, setAvail] = useState<Record<string, number>>({});
  const [qty, setQty] = useState<Record<string, number>>(edit ? edit.items : qp ? qp.form.items : cs && Object.keys(cs.items).length ? cs.items : props.initialProduct ? { [props.initialProduct]: 1 } : {});
  const [sms, setSms] = useState({ transactional: false, marketing: false });
  const [thuSun, setThuSun] = useState(edit?.thuSun ?? qp?.form.thuSun ?? false);
  // Tax exempt (Abraham, Nov 26, 2026, 9:56 PM; Nov 29, 5:32 PM): off by default
  const [exempt, setExempt] = useState({ on: edit?.taxExempt ?? qp?.form.taxExempt ?? false, number: "" });
  const [exemptFile, setExemptFile] = useState<{ name: string; type: string; base64: string } | null>(null);
  // Deep check Nov 30 W: a file sent with the booking goes inside the request as text (a third bigger), so over 3 MB the
  // whole booking would fail; such a file is attached on the order page instead (staff note, no customer words)
  const [exemptFileNote, setExemptFileNote] = useState<string | null>(null);
  // The card's billing address (Abraham, Nov 29, 2026, 8:43 PM) and the customer's saved home address
  const [billing, setBilling] = useState<BillingInput | null>(null);
  const [homeAddress, setHomeAddress] = useState<string | null>(null);
  const isThursday = Boolean(date) && new Date(`${date}T12:00:00Z`).getUTCDay() === 4;
  const [form, setForm] = useState(edit ? { ...edit.form, termsVia: "", amountPaid: "" } : qp ? { name: qp.form.name, termsVia: "", phone: qp.form.phone, email: qp.form.email, address: qp.form.address, deliveryTime: "", notes: qp.form.notes, amountPaid: "" } : cs ? { name: cs.name, termsVia: "", phone: cs.phone, email: cs.email, address: cs.address, deliveryTime: "", notes: cs.notes, amountPaid: "" } : { name: "", termsVia: "", phone: "", email: "", address: "", deliveryTime: "", notes: "", amountPaid: "" });
  // New plan WF-4.4-7: the quote this form saves to (its next version), and the last save's answer
  const [savedQuote, setSavedQuote] = useState<{ id: number; version: number } | null>(qp ? { id: qp.quoteId, version: qp.version } : null);
  const [quoteResult, setQuoteResult] = useState<SaveQuoteResult | null>(null);
  const [editResult, setEditResult] = useState<EditResult | null>(null);
  const loadedAtRef = useRef<string | undefined>(edit?.loadedAt); // new plan WF-4.4: when the order was last changed, as seen here
  // deep check A-10: the answer to "this phone belongs to another customer" (sent with the next save)
  const choiceRef = useRef<"move" | "keep" | null>(null);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      savedAddressAction(form.phone).then((a) => live && setHomeAddress(a)).catch(() => live && setHomeAddress(null));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [form.phone]);
  const w = (k: string, d: string) => props.words?.[k] ?? d;
  const payChoices = POS_PAY_CHOICES.filter(([k]) => !(props.payChoicesOff ?? []).includes(k)).map(([k, l]) => [k, w(`pay_${k}`, l)] as const);
  const [payment, setPayment] = useState<"link" | "card" | "cash" | "check" | "later" | "hold">(payChoices.some(([k]) => k === "link") ? "link" : payChoices[0][0]);
  // Put on hold (Abraham, Nov 26, 2026, 11:19 PM): for how long, or until an exact date and time (Eastern)
  const [hold, setHold] = useState({ mode: "length" as "length" | "exact", amount: "", unit: "hours", date: "", time: "" });
  const [result, setResult] = useState<PosResult | null>(null);
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [check, setCheck] = useState<DateCheck | null>(null);
  const [pending, start] = useTransition();
  // WF-4.4-9: the read-back summary (open, and whether staff ticked Confirmed)
  const [readBackOpen, setReadBackOpen] = useState(false);
  const [readBackTick, setReadBackTick] = useState(false);
  // A458: the setup surface (staff only; sent only while the list is shown)
  const [surface, setSurface] = useState(props.surfaces?.initial ?? "");
  // WF-4.4-5: the nearest options found for an item with none free (per item, for the chosen date)
  const [alts, setAlts] = useState<Record<number, Awaited<ReturnType<typeof alternativesFor>> | "loading">>({});
  useEffect(() => setAlts({}), [date]);
  // Audit (Dec 3, 2026): an answer for a date no longer chosen is dropped (the date changed while it was looking)
  const dateNow = useRef(date);
  dateNow.current = date;
  // Ocean balls right after a jumping balloon is added (Abraham, Nov 19, 2026): asked under that balloon
  const [oceanFor, setOceanFor] = useState<number | null>(null);
  const types = parseItemTypes(props.itemTypes ?? "");
  const setKind = (c: { id: number }) => types.categories[String(c.id)];
  const oceanCat = props.categories.find((c) => (setKind(c) ? setKind(c) === "ocean_balls" : OCEAN.test(c.name.trim())));
  const oceanItems = oceanCat ? props.products.filter((p) => p.categoryId === oceanCat.id) : [];
  // Inflatable mazes and the additional gun packs (Abraham, Nov 24, 2026: packs only with a maze on the booking)
  const addonCatIds = new Set(props.categories.filter((c) => categoryKind(c, types) === "laser_addons").map((c) => c.id));
  const laserCatIds = new Set(props.categories.filter((c) => categoryKind(c, types) === "laser_tag").map((c) => c.id));
  const mazeIds = new Set(props.products.filter((p) => laserCatIds.has(p.categoryId) && isMazeRole(laserRole(p, "laser_tag", types))).map((p) => p.id));
  const addonIds = new Set(props.products.filter((p) => addonCatIds.has(p.categoryId)).map((p) => p.id));
  const mazePicked = [...mazeIds].some((id) => (qty[id] || 0) > 0);
  const addonsNeedAMaze = props.addonsMazeOnly !== false;
  const balloonCats = new Set(props.categories.filter((c) => (setKind(c) ? setKind(c) === "jumping_balloon" : BALLOON.test(c.name) && !OCEAN.test(c.name.trim()))).map((c) => c.id));

  useEffect(() => {
    calendarFor(props.today, 14).then(setDays);
  }, [props.today]);

  useEffect(() => {
    if (!date) return;
    let live = true;
    // the real days (Thursday to Sunday: until Monday); editing: this order's own units count as free
    (edit ? availabilityForEdit(edit.orderId, date, thuSun) : availabilityFor(date, thuSun)).then((a) => live && setAvail(a));
    checkDateFor(date).then((c) => live && setCheck(c));
    return () => {
      live = false;
    };
  }, [date, result, editResult, thuSun, editId]); // eslint-disable-line react-hooks/exhaustive-deps -- by value (Book It fix, Dec 2)

  const total = useMemo(
    () => props.products.reduce((s, p) => s + (qty[p.id] || 0) * p.priceCents, 0),
    [qty, props.products],
  );

  // Live total (Nov 24, 2026): items, delivery, sales tax and total, the same math the saved booking gets
  const [quote, setQuote] = useState<(BookingQuote & { setup?: { name: string; cents: number }; discountCents?: number; discountProblem?: string }) | null>(null);
  const [setupOn, setSetupOn] = useState(qp?.form.setup ?? false);
  // Audit (Dec 3, 2026): a change after the read-back clears Confirmed, so it is read back again
  useEffect(() => setReadBackTick(false), [date, qty, thuSun, setupOn, form.name, form.phone, form.email, form.address, form.deliveryTime]);
  // Add Discount on New Booking (Abraham, Dec 2, 2026): dollars or percent on the whole order, with a reason
  const [disc, setDisc] = useState<{ open: boolean; type: "amount" | "percent"; value: string; after: boolean; reason: string }>({ open: false, type: "amount", value: "", after: false, reason: "" });
  const discInput = !edit && disc.open && disc.value.trim() ? { type: disc.type, value: disc.value, afterDelivery: disc.after, reason: disc.reason } : null;
  const discKey = JSON.stringify(discInput);
  const [quoting, setQuoting] = useState(false);
  const qtyKey = JSON.stringify(Object.entries(qty).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)));
  useEffect(() => {
    if (!date || total === 0) {
      setQuote(null);
      return;
    }
    let live = true;
    setQuoting(true);
    const t = window.setTimeout(() => {
      quoteAction({ date, items: qty, phone: form.phone, address: form.address, thuSun: thuSun && isThursday, taxExempt: exempt.on, setup: Boolean(props.setup) && setupOn, discount: discInput })
        .then((q) => live && setQuote(q))
        .catch(() => live && setQuote(null))
        .finally(() => live && setQuoting(false));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [date, qtyKey, form.address, form.phone, thuSun, isThursday, total, exempt.on, setupOn, setupKey, discKey]); // eslint-disable-line react-hooks/exhaustive-deps -- by value (Book It fix, Dec 2)
  // Edit order (deep audit, Dec 1, 2026): the order's services (Setup, Delivery...) and their tax count in the total shown,
  // so it is the order's real total next to what was already paid
  const svc = edit && edit.servicesCents > 0 ? { cents: edit.servicesCents, tax: edit.servicesTaxCents } : null;
  const fullTotal = quote?.totalCents != null ? quote.totalCents + (svc ? svc.cents + svc.tax : 0) : null;

  // Deep check 09:00 P27: an amount staff typed (a deposit) is never overwritten when the quote comes back; choosing
  // another payment method fills in the total again
  const [amountTyped, setAmountTyped] = useState(false);
  useEffect(() => setAmountTyped(false), [payment]);
  useEffect(() => {
    const v = amountPrefill(payment, amountTyped, fullTotal, total);
    if (v !== null) setForm((f) => ({ ...f, amountPaid: v }));
  }, [payment, total, fullTotal, amountTyped]);

  // Directory suggestions (Owner only) as a name, phone number or street is typed (Nov 24, 2026)
  const [lookFor, setLookFor] = useState<{ field: "name" | "phone" | "address"; text: string } | null>(null);
  const [hits, setHits] = useState<DirectoryHit[]>([]);
  useEffect(() => {
    if (!lookFor || lookFor.text.trim().length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      directorySuggestAction(lookFor.text).then((h) => live && setHits(h)).catch(() => live && setHits([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [lookFor]);
  // B7 (Abraham, Nov 30, 2026, 8:08 PM): a switch turns Directory search off, so staff type freely: no suggestions,
  // nothing replaced, the typed values are saved as entered
  const [useDirectory, setUseDirectory] = useState(true);
  // B6 (Hark for Abraham, Dec 1, 2026): a picked name is last name first ("Gluck, Mordche"), as householdName()
  const pick = (h: DirectoryHit) => {
    setForm((f) => fillFromDirectory(f, h, phoneShown));
    setLookFor(null);
    setHits([]);
  };
  const typing = (k: "name" | "phone" | "address") => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [k]: e.target.value });
    setLookFor(useDirectory ? { field: k, text: e.target.value } : null);
  };
  // B7: the magnifying glass searches the Directory by what is typed in that field (an address, a phone or a name)
  const searchNow = (k: "name" | "phone" | "address") => {
    if (!useDirectory) return;
    const text = form[k].trim();
    if (text.length < 2) return;
    setLookFor({ field: k, text });
    directorySuggestAction(text).then((h) => setHits(h)).catch(() => setHits([]));
  };
  const searchIcon = (k: "name" | "phone" | "address") =>
    useDirectory ? (
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => searchNow(k)} className="shrink-0 rounded-xl border border-[#D9E3F0] bg-white px-3 text-[#123D73] hover:bg-[#F2F6FB]" title={w("dirSearchIcon", "Search the Directory")} aria-label={w("dirSearchIcon", "Search the Directory")} data-dir-search={k}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      </button>
    ) : null;
  const suggestions = (k: "name" | "phone" | "address") =>
    useDirectory && lookFor?.field === k && hits.length > 0 ? (
      <ul className="mt-1 max-h-72 overflow-auto rounded-xl border border-[#D9E3F0] bg-white text-sm shadow-lg" role="listbox" data-dir-suggest>
        {hits.map((h) => (
          <li key={h.id}>
            <button type="button" role="option" aria-selected={false} onMouseDown={(e) => (e.preventDefault(), pick(h))} className="block w-full px-3 py-2 text-left hover:bg-[#F2F6FB]" data-dir-hit={h.id}>
              <span className="font-bold">{h.lastName}, {h.firstName}</span>
              {h.shared && <span className="ml-2 rounded-full bg-[#FFF6D6] px-2 py-0.5 text-[11px] font-bold text-[#8A6100]">Shared number</span>}
              <span className="block text-[13px] text-[#4A5B72]">{h.house} {h.street}{h.unit ? `, unit ${h.unit}` : ""}, {h.town} {h.zip}{h.phone ? ` · ${phoneShown(h.phone)}` : ""}</span>
            </button>
          </li>
        ))}
      </ul>
    ) : null;
  const linkBlocked = Boolean(quote?.problem); // no booking at all until the address can be priced (delivery always applies)
  // Book It fix (Dec 2, 2026): why Book It cannot be pressed (staff-only Admin words), or null
  // item 41 (Dec 2, 2026): add-ons the Owner marked Required on a chosen item's type (Catalog > Item types); a staff
  // note only, booking is not blocked
  const chosenCats = props.categories.filter((c) => props.products.some((p) => p.categoryId === c.id && (qty[p.id] ?? 0) > 0));
  const missingAddOns = missingRequiredAddOns(chosenCats, types);
  const blockedWhy = posBlockedReason({ date, itemCount: total, checkOk: check?.ok !== false, addressProblem: linkBlocked, termsMissing: !edit && props.askTerms !== false && !form.termsVia });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = (readBackConfirmed?: boolean) =>
    start(async () => {
      if (edit) {
        setEditResult(null);
        const r = await editOrderAction(edit.orderId, { date, items: qty, name: form.name, phone: form.phone, email: form.email, address: form.address, deliveryTime: form.deliveryTime, notes: form.notes, thuSun: thuSun && isThursday, ...(choiceRef.current ? { customerChoice: choiceRef.current } : {}), loadedAt: loadedAtRef.current, ...(props.surfaces ? { surface } : {}) });
        if (r.ok && r.loadedAt) loadedAtRef.current = r.loadedAt;
        choiceRef.current = null;
        setEditResult(r);
        return;
      }
      // Book It fix (Dec 2, 2026): pressed while the live total is still loading, a cash or check amount nobody typed is
      // the server's price for this booking, never the items-only total
      let amountPaid = form.amountPaid;
      if (quoting && !amountTyped && (payment === "cash" || payment === "check")) {
        const q = await quoteAction({ date, items: qty, phone: form.phone, address: form.address, thuSun: thuSun && isThursday, taxExempt: exempt.on, setup: Boolean(props.setup) && setupOn, discount: discInput }).catch(() => null);
        const v = amountPrefill(payment, false, q?.totalCents ?? null, total);
        if (v !== null && q?.totalCents != null) amountPaid = v;
      }
      const holdFields = payment === "hold" ? (hold.mode === "length" ? { holdAmount: hold.amount, holdUnit: hold.unit } : { holdDate: hold.date, holdTime: hold.time }) : {};
      const r = await createBookingAction({ date, items: qty, ...form, amountPaid, payment, ...holdFields, smsTransactional: sms.transactional, smsMarketing: sms.marketing, thuSun: thuSun && isThursday, taxExempt: exempt.on, exemptNumber: exempt.number, exemptFile: exempt.on ? exemptFile : null, billing: payment === "card" ? billing : null, setup: Boolean(props.setup) && setupOn, discount: discInput, readBackConfirmed: readBackConfirmed === true, ...(props.surfaces ? { surface } : {}) });
      setResult(r);
      if (r.ok) {
        setReadBackOpen(false);
        setReadBackTick(false);
        setQty({});
        setForm({ name: "", phone: "", email: "", address: "", deliveryTime: "", notes: "", amountPaid: "", termsVia: "" });
        setSurface("");
        setAmountTyped(false);
        setSms({ transactional: false, marketing: false });
        setExempt({ on: false, number: "" });
        setBilling(null);
        setExemptFile(null);
        // New plan WF-4.4-7: the next customer starts a new quote, never a version of this one
        setSavedQuote(null);
        setQuoteResult(null);
      }
    });

  return (
    <div className="grid gap-5 2xl:grid-cols-[1.3fr_1fr]">
      <div className="card min-w-0 p-5">
        <label className="label">{w("dateLabel", "Event (delivery) date — pickup is the next open day")}</label>
        {/* Coming days with Hebrew dates; closed days (Shabbes, Yom Tov, other closed days) can't be chosen. */}
        {props.monthCalendar ? (
          <MonthCalendar today={props.today} value={date} onPick={edit?.addOnly ? () => undefined : setDate} monthView={props.monthView} pastOk={props.pastOk && !edit} />
        ) : (
        <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1" data-pos-calendar>
          {days.map((d) => (
            <button
              key={d.date}
              type="button"
              disabled={d.closed && !d.mutze}
              onClick={() => setDate(d.date)}
              title={d.closed ? `Closed: ${d.reason}` : d.names.join(", ") || d.hebrew}
              className={`min-w-[5.5rem] shrink-0 rounded-lg border px-2 py-1.5 text-left text-xs ${d.date === date ? "border-navy bg-navy text-white" : d.mutze ? "border-line bg-white hover:border-navy" : d.closed ? "border-line bg-bg text-muted line-through" : d.holidayWeek ? "border-[#CFE6FB] bg-[#EEF7FF] hover:border-navy" : "border-line bg-white hover:border-navy"}`}
            >
              <span className="block font-bold">{englishDate(d.date, "short")}</span>
              <HebrewDay yi iso={d.date} className="block" />
              <span className="block whitespace-normal break-words">{d.mutze ? d.names.filter((n) => !/^(Shabbes|שבת)/.test(n))[0] ?? "" : d.closed ? d.reason : d.closesAtLabel ? "Closes early" : d.names[0] ?? ""}</span>
            </button>
          ))}
        </div>
        )}
        {!props.monthCalendar && <input type="date" min={props.today} value={date} onChange={(e) => setDate(e.target.value)} className="input mb-3 max-w-xs" />}
        {check && (
          <div data-date-check className={`mb-5 rounded-lg p-3 text-sm ${check.ok ? "bg-bg" : "bg-[#ffe6e4] font-semibold text-[#b3261e]"}`}>
            <div className="font-bold">
              <DualDate yi iso={check.day.date} />
              {check.day.names.length > 0 && <span className="font-normal"> · {check.day.names.join(", ")}</span>}
            </div>
            {!check.ok && <div>{check.message}</div>}
            {check.day.closesAtLabel && <div className="badge badge-pending mt-1">{check.day.closesAtLabel}</div>}
            {check.mutze && (
              <div className="mt-2 rounded-lg border-2 border-navy bg-white p-2 font-semibold text-navy" data-mutze-staff>
                Mutze Shabbos (after Shabbos): {check.mutze.deliveryLabel.replace("Mutze Shabbos, d", "D")}. Pickup {check.mutze.pickupLabel}. One day&apos;s price.
              </div>
            )}
            {/* Deep check Nov 30 W: no Thursday to Sunday in Chanukah and Chol Hamoed weeks (no offers those weeks; the tick
                was ignored by the booking anyway) */}
            {check.ok && !(thuSun && isThursday && !check.day.holidayWeek) && <div className="mt-1">Pickup: <DualDate yi iso={check.pickup} /></div>}
            {check.ok && props.offerThuSun && isThursday && !check.day.holidayWeek && (
              <label className="mt-2 flex items-center gap-2 font-semibold" data-thu-sun>
                <input type="checkbox" checked={thuSun} onChange={(e) => setThuSun(e.target.checked)} /> Thursday to Sunday offer: pickup Monday, 1.5 times the rental
              </label>
            )}
            {check.pickupWarning && <div className="mt-1 font-semibold text-navy">{check.pickupWarning}</div>}
          </div>
        )}
        {!date && <p className="text-muted">Pick a date to see what&apos;s available.</p>}
        {date &&
          props.categories.map((c) => {
            const items = props.products.filter((p) => p.categoryId === c.id);
            if (!items.length) return null;
            // The additional gun packs only with an inflatable maze on this booking (Abraham, Nov 24, 2026; the server
            // refuses them otherwise too)
            if (/^laser tag add-ons$/i.test(c.name) && addonsNeedAMaze && !mazePicked) return null;
            return (
              <div key={c.id} className="mb-4">
                {/* Grouped per category, in the Catalog's order (Abraham, Nov 28, 2026, 8:03 PM) */}
                <h3 className="mb-2 border-b-2 border-navy pb-1 text-base font-black text-navy" data-pos-category>{c.name}</h3>
                {items.map((p) => {
                  const free = avail[p.id] ?? 0;
                  const q = qty[p.id] || 0;
                  return (
                    <Fragment key={p.id}>
                    <div className="flex items-center gap-3 border-b border-line py-2.5" data-pos-item={p.id}>
                      {/* The item's Catalog photo (Abraham, Nov 28, 2026, 8:03 PM), so staff always see what it is */}
                      {props.showPhotos === false || props.pickerStyle === "list" ? null : props.photos?.[p.id] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={props.photos[p.id]!} alt={itemDisplayName(c.name, p.name)} loading="lazy" className="h-16 w-16 shrink-0 rounded-lg border border-line object-cover sm:h-20 sm:w-20" data-pos-photo />
                      ) : (
                        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-line text-center text-[10px] text-muted sm:h-20 sm:w-20" data-pos-no-photo>No photo in Catalog</div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold" data-pos-name>{props.pickerStyle === "nameOnly" || props.pickerStyle === "list" ? p.name : itemDisplayName(c.name, p.name)}</div>
                        {props.pickerStyle !== "list" && <div className="text-sm text-muted">{money(p.priceCents)} · {p.quantity} owned</div>}
                        {/* How many are still free for this day, in big letters, red at 0 */}
                        <div className={`${props.availableSize === "small" ? "text-sm font-bold" : props.availableSize === "medium" ? "text-base font-black sm:text-lg" : "text-xl font-black sm:text-2xl"} leading-tight ${free ? "text-[#13895C]" : "text-[#C83A2F]"}`} data-pos-available={free} data-pos-available-size={props.availableSize ?? "large"}>
                          {free ? `${free} available` : "0 available"}
                        </div>
                        {props.subRent?.[p.id] ? <div className="text-xs font-semibold text-[#8A5A00]" data-pos-subrent={props.subRent[p.id]}>Includes up to {props.subRent[p.id]} beyond stock, to sub-rent</div> : null}
                        {props.alternatives && !free && date && (() => {
                          const a = alts[p.id];
                          if (a === undefined) return <button type="button" className="text-xs font-semibold underline" onClick={() => { setAlts((x) => ({ ...x, [p.id]: "loading" })); const asked = date; alternativesFor(p.id, asked).then((r) => { if (dateNow.current === asked) setAlts((x) => ({ ...x, [p.id]: r })); }); }} data-pos-alt-show>Show Other Options</button>;
                          if (a === "loading") return <p className="text-xs text-muted">Looking…</p>;
                          if (!a || (!a.sizes.length && !a.before && !a.after)) return <p className="text-xs text-muted" data-pos-alt-none>No other size or nearby day is free.</p>;
                          return (
                            <div className="mt-1 flex flex-wrap gap-1.5 text-xs" data-pos-alts>
                              {a.sizes.map((s) => {
                                const other = props.products.find((x) => x.id === s.id);
                                return <button key={s.id} type="button" className="btn-ghost px-2 py-1 text-xs" disabled={edit?.addOnly === true} onClick={() => setQty({ ...qty, [s.id]: (qty[s.id] || 0) + 1 })} data-pos-alt-size={s.id}>Add {other ? itemDisplayName(props.categories.find((k) => k.id === other.categoryId)?.name ?? "", other.name) : s.name} ({s.dir === "up" ? "Bigger" : "Smaller"})</button>;
                              })}
                              {!edit?.addOnly && a.before && <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setDate(a.before!)} data-pos-alt-day={a.before}>Free {englishDate(a.before, "short")}</button>}
                              {!edit?.addOnly && a.after && <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setDate(a.after!)} data-pos-alt-day={a.after}>Free {englishDate(a.after, "short")}</button>}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn-ghost h-9 w-9 !p-0"
                          disabled={!q || (edit?.addOnly === true && q <= (edit.items[p.id] ?? 0))}
                          onClick={() => {
                            const next: Record<string, number> = { ...qty, [p.id]: q - 1 };
                            // the last maze taken off: its additional gun packs go too
                            if (addonsNeedAMaze && mazeIds.has(p.id) && ![...mazeIds].some((id) => (next[id] || 0) > 0)) for (const id of addonIds) next[id] = 0;
                            setQty(next);
                          }}
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-bold">{q}</span>
                        <button
                          type="button"
                          className="btn-ghost h-9 w-9 !p-0"
                          disabled={q >= free}
                          onClick={() => {
                            setQty({ ...qty, [p.id]: q + 1 });
                            if (balloonCats.has(p.categoryId) && oceanItems.length) setOceanFor(p.id);
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {oceanFor === p.id && (
                      <div className="mb-2 rounded-lg border border-navy/20 bg-bg p-3" data-ocean-offer>
                        <div className="mb-2 text-sm font-bold">Would you like to add ocean balls?</div>
                        <div className="flex flex-wrap gap-2">
                          {oceanItems.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              className="btn-ghost !min-h-9 !py-1 text-sm"
                              disabled={(qty[o.id] || 0) >= (avail[o.id] ?? 0)}
                              onClick={() => {
                                setQty((cur) => ({ ...cur, [o.id]: (cur[o.id] || 0) + 1 }));
                                setOceanFor(null);
                              }}
                            >
                              {o.name}, {money(o.priceCents)}
                            </button>
                          ))}
                          <button type="button" className="btn-ghost !min-h-9 !py-1 text-sm text-muted" onClick={() => setOceanFor(null)}>
                            Skip
                          </button>
                        </div>
                      </div>
                    )}
                    </Fragment>
                  );
                })}
              </div>
            );
          })}
      </div>

      <div className="card space-y-3 p-5">
        <h2 className="font-bold">{w("customerHeading", "Customer")}</h2>
        {edit?.addOnly && <p className="rounded-lg bg-bg p-2 text-sm font-semibold text-navy" data-edit-add-only>This order was already delivered: items can be added, but its date, items on it and customer stay as they are.</p>}
        <span className="flex items-center gap-2 text-sm font-bold" data-dir-switch>
          {w("dirSwitch", "Use the Directory")}
          <Segmented on={useDirectory} onChange={(on) => (setUseDirectory(on), setLookFor(null), setHits([]))} ariaLabel={w("dirSwitch", "Use the Directory")} />
        </span>
        <div>
          <div className="flex gap-2">
            <input className="input" placeholder={w("name", "Full name *")} value={form.name} onChange={typing("name")} readOnly={edit?.addOnly} onBlur={() => window.setTimeout(() => setLookFor(null), 150)} autoComplete="off" data-pos-name />
            {searchIcon("name")}
          </div>
          {suggestions("name")}
        </div>
        <div>
          <div className="flex gap-2">
            <input className="input" placeholder={w("phone", "Mobile phone")} inputMode="tel" value={form.phone} onChange={typing("phone")} readOnly={edit?.addOnly} onBlur={() => window.setTimeout(() => setLookFor(null), 150)} autoComplete="off" data-pos-phone />
            {searchIcon("phone")}
          </div>
          {suggestions("phone")}
        </div>
        <input className="input" placeholder={w("email", "Email (optional)")} type="email" value={form.email} onChange={set("email")} readOnly={edit?.addOnly} />
        <div>
          <div className="flex gap-2">
            <input className="input" placeholder={w("address", "Delivery address (or type a name, phone or street to find it in the Directory)")} value={form.address} onChange={typing("address")} readOnly={edit?.addOnly} onBlur={() => window.setTimeout(() => setLookFor(null), 150)} autoComplete="off" data-pos-address />
            {searchIcon("address")}
          </div>
          {suggestions("address")}
        </div>
        {/* Whole rental days (Abraham): no delivery time; delivery is always 9:00 AM - 12:00 PM, pickup by 9:00 AM */}
        <p data-rental-window className="text-sm text-muted">Delivery {props.rentalTimes?.window ?? DELIVERY_WINDOW} · pickup by {props.rentalTimes?.pickupBy ?? PICKUP_BY} on the pickup day</p>
        <textarea aria-label="Notes" className="input" placeholder={w("notes", "Notes")} rows={2} value={form.notes} onChange={set("notes")} />
        {props.surfaces && (
          // New plan A458 (surfaceAccessoriesOn): staff only; the free stakes or sandbags for the surface are added to the order
          <label className="block" data-pos-surface>
            <span className="label">Setup Surface (Staff Only)</span>
            <select className="input" value={surface} onChange={(e) => setSurface(e.target.value)}>
              <option value="">Not Picked</option>
              {props.surfaces.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <span className="text-xs text-muted">The free accessories for this surface (for example stakes on grass) are added to the order for the crew. No charge.</span>
          </label>
        )}
        {props.askTerms !== false && !edit && (
        <label className="block">
          <span className="label">{w("termsLabel", "Customer accepted the Terms and Conditions by *")}</span>
          <select className="input" value={form.termsVia} onChange={set("termsVia")} required>
            <option value="">Choose How They Accepted</option>
            <option value="phone">Phone</option>
            <option value="text">Text Message</option>
            <option value="email">Email</option>
            <option value="in_person">In Person</option>
          </select>
        </label>
        )}

        {!edit && (
        <div className="rounded-xl border border-line p-3" data-pos-tax-exempt>
          <label className="flex items-start gap-2 text-sm font-semibold">
            <input type="checkbox" className="mt-1" checked={exempt.on} onChange={(e) => setExempt({ ...exempt, on: e.target.checked })} />
            <span>
              {w("taxExempt", "Tax Exempt")}
              <span className="block text-xs font-normal text-muted">{w("taxExemptExplain", TAX_EXEMPT_EXPLAIN)}</span>
            </span>
          </label>
          {exempt.on && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="label">{w("exemptNumber", "Exempt Organization Number (6 Digits)")}</span>
                <input className="input" value={exempt.number} onChange={(e) => setExempt({ ...exempt, number: e.target.value })} placeholder="EX-123456" />
              </label>
              <label className="block">
                <span className="label">{w("exemptFile", "Certificate (PDF or Photo)")}</span>
                <input
                  className="input"
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    setExemptFileNote(null);
                    if (!f) return setExemptFile(null);
                    if (f.size > POS_EXEMPT_FILE_MAX) {
                      setExemptFile(null);
                      e.target.value = "";
                      return setExemptFileNote("This file is too big to send with the booking. Book it first, then attach the certificate on the order page (under 4 MB).");
                    }
                    const reader = new FileReader();
                    reader.onload = () => setExemptFile({ name: f.name, type: f.type, base64: String(reader.result).split(",")[1] ?? "" });
                    reader.readAsDataURL(f);
                  }}
                />
              </label>
              {exemptFileNote && <p className="text-xs font-semibold text-red-700 sm:col-span-2" data-exempt-file-note>{exemptFileNote}</p>}
              <p className="text-xs text-muted sm:col-span-2">{TAX_EXEMPT_DETAILS}</p>
            </div>
          )}
        </div>

        )}

        {props.consent && !edit && (
          <TextConsentBoxes staff transactionalText={props.consent.transactionalText} marketingText={props.consent.marketingText} transactional={sms.transactional} marketing={sms.marketing} onChange={setSms} smsNumber={props.consent.smsNumber} />
        )}

        {!edit && <h2 className="pt-2 font-bold">{w("paymentHeading", "Payment")}</h2>}
        {!edit && (
        <div className="grid grid-cols-2 gap-2">
          {/* Abraham, Nov 24, 2026: Cash and Check, then card and Pay on delivery, then the payment link on one long line */}
          {payChoices.map(([v, l]) => (
            <button key={v} type="button" onClick={() => setPayment(v)} className={`btn-ghost text-sm ${v === "link" || v === "hold" ? "col-span-2" : ""} ${payment === v ? "!border-navy !bg-bg" : ""}`} data-pay-option={v}>
              {l}
            </button>
          ))}
        </div>
        )}
        {!edit && (payment === "cash" || payment === "check") && (
          <input className="input" placeholder={w("amountReceived", "Amount received")} inputMode="decimal" value={form.amountPaid} onChange={(e) => (setAmountTyped(true), set("amountPaid")(e))} />
        )}
        {!edit && payment === "hold" && (
          <div className="space-y-2 rounded-lg bg-bg p-3 text-sm" data-pos-hold>
            <p className="text-xs text-muted">{props.holdExplain}</p>
            <div className="flex gap-3">
              <label className="flex items-center gap-1"><input type="radio" checked={hold.mode === "length"} onChange={() => setHold((h) => ({ ...h, mode: "length" }))} /> {w("holdLength", "For How Long")}</label>
              <label className="flex items-center gap-1"><input type="radio" checked={hold.mode === "exact"} onChange={() => setHold((h) => ({ ...h, mode: "exact" }))} /> {w("holdExact", "Until a Date and Time")}</label>
            </div>
            {hold.mode === "length" ? (
              <div className="flex gap-2">
                <input className="input w-24" inputMode="numeric" placeholder="2" aria-label="How long" value={hold.amount} onChange={(e) => setHold((h) => ({ ...h, amount: e.target.value }))} />
                <select className="input w-32" aria-label="Minutes, hours or days" value={hold.unit} onChange={(e) => setHold((h) => ({ ...h, unit: e.target.value }))}>
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
              </div>
            ) : (
              <div className="flex gap-2">
                <input type="date" className="input" aria-label="End date" value={hold.date} onChange={(e) => setHold((h) => ({ ...h, date: e.target.value }))} />
                <input type="time" className="input w-32" aria-label="End time (Eastern)" value={hold.time} onChange={(e) => setHold((h) => ({ ...h, time: e.target.value }))} />
                <span className="self-center text-xs text-muted">Eastern time</span>
              </div>
            )}
          </div>
        )}

        <div className="space-y-1 border-t border-line pt-3 text-sm" data-pos-totals>
          <div className="flex justify-between"><span className="text-muted">Items</span><span className="font-semibold" data-pos-items>{money(quote?.itemsCents ?? total)}</span></div>
          {quote && quote.offerCents !== 0 && (
            <div className="flex justify-between"><span className="text-muted">{quote.offerNote}</span><span className="font-semibold">{quote.offerCents > 0 ? `−${money(quote.offerCents)}` : `+${money(-quote.offerCents)}`}</span></div>
          )}
          {/* One discount per order (Abraham, Dec 2, 2026, 12:04 AM): his line, to read to the customer */}
          {quote?.oneDiscount && <p className="text-xs text-muted" data-pos-one-discount>{quote.oneDiscount}</p>}
          {props.setup && (
            <label className="flex cursor-pointer items-center gap-2 py-1" data-pos-setup>
              <input type="checkbox" checked={setupOn} onChange={(e) => setSetupOn(e.target.checked)} className="h-4 w-4 accent-navy" />
              {/* first item + each additional item (Abraham, Dec 1, 2026, 3:49 PM ET), for the items chosen now */}
              {/* outside Kiryas Joel the live total's price (first item + the outside extra) once the address is checked */}
              <span className="font-semibold">{props.setup.name} {money(quote?.setup?.cents ?? props.setup.firstCents + Math.max(0, Object.values(qty).reduce((n, v) => n + (Number(v) || 0), 0) - 1) * (props.setup.additionalCents ?? 0))}</span>
            </label>
          )}
          {quote?.setup && (
            <div className="flex justify-between"><span className="text-muted">{quote.setup.name}</span><span className="font-semibold" data-pos-setup-line>{money(quote.setup.cents)}</span></div>
          )}
          {!edit && (
            <div className="rounded-lg border border-line p-2" data-pos-discount>
              {!disc.open ? (
                <button type="button" className="text-sm font-semibold text-navy underline" data-pos-add-discount onClick={() => setDisc({ ...disc, open: true })}>Add Discount</button>
              ) : (
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="block"><span className="label">Discount Type</span>
                      <select className="input w-auto" value={disc.type} onChange={(e) => setDisc({ ...disc, type: e.target.value === "percent" ? "percent" : "amount" })} name="posDiscountType">
                        <option value="amount">Dollar Amount ($)</option>
                        <option value="percent">Percent (%)</option>
                      </select>
                    </label>
                    <label className="block"><span className="label">{disc.type === "percent" ? "Percent (0 to 100)" : "Amount ($)"}</span><input className="input w-28" inputMode="decimal" value={disc.value} onChange={(e) => setDisc({ ...disc, value: e.target.value })} name="posDiscountValue" /></label>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="flex items-center gap-1"><input type="radio" checked={!disc.after} onChange={() => setDisc({ ...disc, after: false })} /> Before the Delivery Fee (Usual)</label>
                    <label className="flex items-center gap-1"><input type="radio" checked={disc.after} onChange={() => setDisc({ ...disc, after: true })} /> After the Delivery Fee</label>
                  </div>
                  <label className="block"><span className="label">Reason (Optional, the Customer Sees It)</span><input className="input" maxLength={120} value={disc.reason} onChange={(e) => setDisc({ ...disc, reason: e.target.value })} name="posDiscountReason" /></label>
                  <p className="text-xs text-muted">On the whole order. For one item only, add it on the order page after booking.</p>
                  <button type="button" className="text-xs font-semibold text-[#C83A2F] underline" onClick={() => setDisc({ open: false, type: "amount", value: "", after: false, reason: "" })}>Remove Discount</button>
                </div>
              )}
            </div>
          )}
          {quote?.discountCents ? (
            <div className="flex justify-between" data-pos-discount-line><span className="text-muted">Discount{disc.reason.trim() ? `: ${disc.reason.trim()}` : ""}</span><span className="font-semibold">−{money(quote.discountCents)}</span></div>
          ) : null}
          {quote?.discountProblem && <p className="text-xs font-bold text-[#b3261e]" role="alert">{quote.discountProblem}</p>}
          <div className="flex justify-between"><span className="text-muted">Delivery</span><span className="font-semibold" data-pos-delivery>{quote?.deliveryCents != null ? money(quote.deliveryCents) : "—"}</span></div>
          {svc && <div className="flex justify-between" data-pos-services><span className="text-muted">Services</span><span className="font-semibold">{money(svc.cents)}</span></div>}
          <div className="flex justify-between"><span className="text-muted">Sales tax{quote?.taxPercent != null ? ` (${quote.taxPercent}%)` : ""}</span><span className="font-semibold" data-pos-tax>{quote?.taxCents != null ? money(quote.taxCents + (svc?.tax ?? 0)) : "—"}</span></div>
          <div className="flex items-start justify-between gap-3 pt-1">
            <span className="pt-1.5 text-base text-muted">Total</span>
            <div className="text-right">
              <span className="text-2xl font-black" data-pos-total>{fullTotal != null ? money(fullTotal) : money(total)}</span>
              {quoting && <span className="ml-2 text-xs text-muted">updating…</span>}
              {quote?.problem && <p className="mt-1 max-w-xs text-xs font-bold text-[#b3261e]" role="alert" data-pos-problem>{quote.problem}</p>}
              {fullTotal == null && !quote?.problem && total > 0 && <p className="text-xs text-muted">Items only, until the address is priced</p>}
            </div>
          </div>
          {linkBlocked && <p className="rounded-lg bg-[#ffe6e4] p-2 text-xs font-bold text-[#b3261e]" data-pos-link-blocked>No booking until the address can be priced.</p>}
          {edit && editPaidLine(edit)}
          {!edit && payment === "card" && !linkBlocked && <BillingAddressBoxes deliveryAddress={form.address.trim() || null} homeAddress={homeAddress} value={billing} onChange={setBilling} words={{ delivery: w("billingDelivery", ""), home: w("billingHome", ""), explain: w("billingExplain", "") }} />}
          {!edit && payment === "card" && !linkBlocked && <p className="rounded-lg bg-bg p-2 text-xs text-muted" data-pos-card-note>After Book it, open the secure Sola card page and type the customer&apos;s credit or debit card there. The card number never goes through our system.</p>}
        </div>
        {/* Book It fix (Dec 2, 2026): never held back by the live total loading (the server prices the order on save);
            when it is held back for a real reason, one line says which */}
        <button className="btn w-full py-3.5" disabled={pending || Boolean(blockedWhy)} onClick={() => (props.readBack && !edit ? (setReadBackOpen(true), setReadBackTick(false)) : submit())} data-pos-submit>
          {edit ? (pending ? "Saving…" : "Save Changes") : pending ? "Booking…" : w("bookButton", "Book It")}
        </button>
        {blockedWhy && !pending && <p className="text-xs font-semibold text-muted" data-pos-blocked-why>{blockedWhy}</p>}
        {props.quotes && !edit && (
          <div className="space-y-2" data-pos-quote>
            <button
              type="button"
              className="btn-ghost w-full py-2.5"
              disabled={pending || !date || total === 0 || !form.name.trim()}
              onClick={() =>
                start(async () => {
                  setQuoteResult(null);
                  const r = await saveQuoteAction({ quoteId: savedQuote?.id ?? null, date, items: qty, name: form.name, phone: form.phone, email: form.email, address: form.address, notes: form.notes, thuSun: thuSun && isThursday, taxExempt: exempt.on, setup: Boolean(props.setup) && setupOn, discount: discInput });
                  if (r.ok && r.quoteId && r.version) setSavedQuote({ id: r.quoteId, version: r.version });
                  setQuoteResult(r);
                })
              }
              data-pos-save-quote
            >
              {savedQuote ? `Save as Version ${savedQuote.version + 1} of This Quote` : "Save as Quote"}
            </button>
            {savedQuote && (
              <button type="button" className="text-xs font-semibold text-navy underline" onClick={() => { setSavedQuote(null); setQuoteResult(null); }} data-pos-new-quote>
                Save the Next One as a New Quote
              </button>
            )}
            {quoteResult && (
              <p className={`rounded-xl p-3 text-sm font-semibold ${quoteResult.ok ? "bg-mint/15 text-[#13895C]" : "bg-coral/10 text-coral-dark"}`} data-pos-quote-result>
                {quoteResult.message} {quoteResult.bookInvoiceId && <Link className="underline" href={`/admin/bookkeeping/invoice/${quoteResult.bookInvoiceId}`}>Open the Quote in Books</Link>}
              </p>
            )}
          </div>
        )}
        {props.readBack && !edit && readBackOpen && !blockedWhy && (
          <div className="rounded-xl border-2 border-ink p-3 text-sm" data-pos-read-back>
            <p className="mb-2 font-bold">Read the Order Back to the Customer</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {readBackLines({
                date: date ? englishDate(date) : "",
                pickup: check?.ok ? englishDate(check.pickup) : null,
                address: form.address,
                items: props.products.filter((p) => (qty[p.id] ?? 0) > 0).map((p) => ({ name: itemDisplayName(props.categories.find((c) => c.id === p.categoryId)?.name ?? "", p.name), qty: qty[p.id] ?? 0 })),
                totalCents: fullTotal,
                itemsCents: total,
                phone: form.phone,
              }).map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="font-semibold text-muted">{k}</dt>
                  <dd data-read-back-line={k}>{v}</dd>
                </Fragment>
              ))}
            </dl>
            <label className="mt-3 flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={readBackTick} onChange={(e) => setReadBackTick(e.target.checked)} data-read-back-tick /> Confirmed With the Customer
            </label>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn flex-1" disabled={pending || !readBackTick} onClick={() => submit(true)} data-read-back-book>{pending ? "Booking…" : "Book It"}</button>
              <button type="button" className="btn-ghost" onClick={() => setReadBackOpen(false)}>Back</button>
            </div>
          </div>
        )}
        {missingAddOns.length > 0 && <p className="text-xs font-semibold text-coral" data-pos-required-addons>Required with these items: {missingAddOns.join(", ")}.</p>}
        {edit && editResult && (
          <div className={`rounded-xl p-3 text-sm font-semibold ${editResult.ok ? "bg-mint/15 text-[#13895C]" : "bg-coral/10 text-coral-dark"}`} data-edit-result>
            {editResult.message} <Link className="underline" href={orderPath(edit.orderId)}>Open Order</Link>
            {editResult.customerQuestion && (
              <span className="mt-2 flex flex-wrap gap-2" data-edit-customer-question>
                <button type="button" className="btn-dark px-3 py-1 text-xs" onClick={() => { choiceRef.current = "move"; submit(); }}>Move to {editResult.customerQuestion.otherName}</button>
                <button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => { choiceRef.current = "keep"; submit(); }}>Keep on {editResult.customerQuestion.currentName}</button>
              </span>
            )}
            {editResult.ok && (
              <EditMoneyPanel
                orderId={edit.orderId}
                paidCents={editResult.paidCents ?? edit.paidCents}
                chargeCents={editResult.chargeCents ?? 0}
                refundCents={editResult.refundCents ?? 0}
                refundQuestion={editResult.refundQuestion}
                refundQuestionCents={editResult.refundQuestionCents}
                cardLast4={editResult.cardLast4 ?? null}
                isOwner={edit.isOwner}
                deliveryAddress={form.address.trim() || null}
                homeAddress={edit.homeAddress}
                savedCardLast4={editResult.savedCardLast4}
              />
            )}
          </div>
        )}
        {result && (
          <p className={`rounded-xl p-3 text-sm font-semibold ${result.ok ? "bg-mint/15 text-[#13895C]" : "bg-coral/10 text-coral-dark"}`}>
            {result.message}{" "}
            {result.orderId && <Link className="underline" href={orderPath(result.orderId)}>Open Order</Link>}
            {result.cardUrl && (
              <a href={result.cardUrl} target="_blank" rel="noopener noreferrer" className="btn mt-3 block w-full py-3 text-center" data-pos-card-page>
                Open the Secure Card Page ({money(result.cardCents ?? 0)})
              </a>
            )}
            {result.cardUrl && result.orderId && <CardPaymentWatcher orderId={result.orderId} />}
          </p>
        )}
      </div>
    </div>
  );
}

/** Edit order: what was already paid, under the new total (so staff see the difference before saving). */
function editPaidLine(e: EditPrefill) {
  return (
    <div className="flex justify-between" data-edit-paid>
      <span className="text-muted">Already paid</span>
      <span className="font-semibold">{money(e.paidCents)}</span>
    </div>
  );
}
