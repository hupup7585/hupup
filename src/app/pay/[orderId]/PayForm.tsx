"use client";

import { SITE_WORD_DEFAULTS } from "@/lib/site-words";
import { titleCase } from "@/lib/title-case";

import { useState, useTransition } from "react";
import { agreeAndPayAction } from "./actions";
import { PAY_AGREE_LABEL, PAY_SMS_HELP_LINE } from "./label";
import TextConsentBoxes from "@/components/TextConsentBoxes";
import { BILLING_SAME_AS_DELIVERY } from "@/lib/billing-address";
import type { BillingBox } from "@/lib/pay-alternatives";

/** Ideas #8 (Dec 4, 2026, Off): the tip box; only Abraham's approved heading and amounts. */
type TipBox = { heading: string; choices: { label: string; cents: number }[]; customOn: boolean; maxCents: number };
/** Ideas #3 (Dec 4, 2026, Off): the amount for this card when paying with more than one card. */
type SplitBox = { label: string; minCents: number; dueCents: number; lastCard: boolean };
const RADIO = "radio";
const TIP_GROUP = "tip";
const OWN = "own";
const money = (c: number) => "$" + (c / 100).toFixed(2);
export function toCents(v: string): number | null {
  const t = v.trim().replace(/^\$/, "");
  return /^\d{1,6}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

/** askTerms false (live site while the Terms are a draft, decision 53): no Terms box, the button works without it. */
/** saveCardLabel (Q23): the box to save the card for later additions; null (never shown) until Abraham approves its words. */
/** The button and the line under it (website plan item 66: Admin website words, starting as today's). */
const PAY_FORM_WORDS = { button: SITE_WORD_DEFAULTS.sitePayButton, pending: SITE_WORD_DEFAULTS.sitePayButtonPending, secureLine: SITE_WORD_DEFAULTS.sitePaySecureLine };

export default function PayForm({ orderId, token, consent, deliveryAddress: givenAddress = null, askTerms = true, saveCardLabel = null, words = PAY_FORM_WORDS, billingBox = "unchecked", greyLine = PAY_SMS_HELP_LINE, tip = null, split = null }: { tip?: TipBox | null; split?: SplitBox | null; greyLine?: string; orderId: number; token: string; consent: { transactionalText: string; marketingText: string; smsNumber: string }; deliveryAddress?: string | null; askTerms?: boolean; saveCardLabel?: string | null; words?: { button: string; pending: string; secureLine: string }; billingBox?: BillingBox }) {
  // Y33 (Dec 3, 2026): hidden = no box, Sola asks for the billing address (as with the box unticked)
  const deliveryAddress = billingBox === "hidden" ? null : givenAddress;
  const [agreed, setAgreed] = useState(false);
  const [saveCard, setSaveCard] = useState(false);
  // Y33: unchecked (the default, today) or prechecked
  const [billingSame, setBillingSame] = useState(billingBox === "prechecked");
  const [sms, setSms] = useState({ transactional: false, marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [tipPick, setTipPick] = useState<number | "own" | null>(null);
  const [tipOwn, setTipOwn] = useState("");
  const [splitAmount, setSplitAmount] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const extras = {
            tipIndex: tip && typeof tipPick === "number" ? tipPick : null,
            tipCents: tip && tipPick === "own" ? (toCents(tipOwn) ?? -1) : null,
            splitCents: split && !split.lastCard && splitAmount.trim() ? (toCents(splitAmount) ?? -1) : null,
          };
          const r = await agreeAndPayAction(orderId, token, agreed, sms, deliveryAddress ? billingSame : false, Boolean(saveCardLabel) && saveCard, extras);
          if (r?.error) setError(r.error);
        });
      }}
    >
      {askTerms && (
      <label className="flex items-start gap-3 text-base">
        <input type="checkbox" name="agree" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-hu-deep" />
        <span>
          {PAY_AGREE_LABEL} (
          <a href="/terms" target="_blank" rel="noopener" className="font-semibold underline underline-offset-4">
            read the Terms and Conditions
          </a>
          )
        </span>
      </label>
      )}
      {/* Abraham, Nov 29, 2026, 8:44 PM: only this box (shown when the order has a delivery address) */}
      {deliveryAddress && (
        <label className="flex items-start gap-3 text-base" data-billing-same>
          <input type="checkbox" name="billingSame" checked={billingSame} onChange={(e) => setBillingSame(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-hu-deep" />
          <span>
            {BILLING_SAME_AS_DELIVERY}
            <span className="block text-sm text-hu-deep/70">{deliveryAddress}</span>
          </span>
        </label>
      )}
      {saveCardLabel && (
        <label className="flex items-start gap-3 text-base" data-save-card>
          <input
            type="checkbox"
            name="saveCard"
            checked={saveCard}
            onChange={(e) => setSaveCard(e.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-hu-deep"
          />
          <span>{saveCardLabel}</span>
        </label>
      )}
      {tip && (
        <fieldset className="space-y-2" data-pay-tip>
          <legend className="text-base font-semibold">{tip.heading}</legend>
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 rounded-lg border border-hu-deep/20 px-3 py-2">
              <input type={RADIO} name={TIP_GROUP} checked={tipPick === null} onChange={() => setTipPick(null)} className="accent-hu-deep" />
              <span>{money(0)}</span>
            </label>
            {tip.choices.map((c, i) => (
              <label key={i} className="flex items-center gap-2 rounded-lg border border-hu-deep/20 px-3 py-2">
                <input type={RADIO} name={TIP_GROUP} checked={tipPick === i} onChange={() => setTipPick(i)} className="accent-hu-deep" />
                <span>{c.label.endsWith("%") ? `${c.label} (${money(c.cents)})` : c.label}</span>
              </label>
            ))}
            {tip.customOn && (
              <label className="flex items-center gap-2 rounded-lg border border-hu-deep/20 px-3 py-2">
                <input type={RADIO} name={TIP_GROUP} checked={tipPick === OWN} onChange={() => setTipPick(OWN)} className="accent-hu-deep" />
                <span>$</span>
                <input inputMode="decimal" aria-label={tip.heading} value={tipOwn} onFocus={() => setTipPick(OWN)} onChange={(e) => setTipOwn(e.target.value)} className="w-24 rounded border border-hu-deep/30 px-2 py-1" />
              </label>
            )}
          </div>
        </fieldset>
      )}
      {split && !split.lastCard && (
        <label className="block space-y-1" data-pay-split>
          <span className="block text-base font-semibold">{split.label}</span>
          <span className="flex items-center gap-2">
            <span>$</span>
            <input inputMode="decimal" value={splitAmount} placeholder={(split.dueCents / 100).toFixed(2)} onChange={(e) => setSplitAmount(e.target.value)} className="w-32 rounded border border-hu-deep/30 px-2 py-1" />
          </span>
        </label>
      )}
      <TextConsentBoxes transactionalText={consent.transactionalText} marketingText={consent.marketingText} transactional={sms.transactional} marketing={sms.marketing} onChange={setSms} smsNumber={consent.smsNumber} helpLine={greyLine} />
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 font-semibold text-red-800">
          {error}
        </p>
      )}
      <button className="hu-btn w-full disabled:opacity-50" disabled={(askTerms && !agreed) || pending}>
        {titleCase(pending ? words.pending : words.button)}
      </button>
      <p className="text-sm text-hu-deep/70">{words.secureLine}</p>
    </form>
  );
}
