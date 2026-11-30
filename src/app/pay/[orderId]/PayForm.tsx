"use client";

import { useState, useTransition } from "react";
import { agreeAndPayAction } from "./actions";
import { PAY_AGREE_LABEL, PAY_SMS_HELP_LINE } from "./label";
import TextConsentBoxes from "@/components/TextConsentBoxes";
import { BILLING_SAME_AS_DELIVERY } from "@/lib/billing-address";

export default function PayForm({ orderId, token, consent, deliveryAddress = null }: { orderId: number; token: string; consent: { transactionalText: string; marketingText: string; smsNumber: string }; deliveryAddress?: string | null }) {
  const [agreed, setAgreed] = useState(false);
  const [billingSame, setBillingSame] = useState(false);
  const [sms, setSms] = useState({ transactional: false, marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await agreeAndPayAction(orderId, token, agreed, sms, deliveryAddress ? billingSame : false);
          if (r?.error) setError(r.error);
        });
      }}
    >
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
      <TextConsentBoxes transactionalText={consent.transactionalText} marketingText={consent.marketingText} transactional={sms.transactional} marketing={sms.marketing} onChange={setSms} smsNumber={consent.smsNumber} helpLine={PAY_SMS_HELP_LINE} />
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 font-semibold text-red-800">
          {error}
        </p>
      )}
      <button className="hu-btn w-full disabled:opacity-50" disabled={!agreed || pending}>
        {pending ? "One moment…" : "Continue to secure payment"}
      </button>
      <p className="text-sm text-hu-deep/70">You will pay on our payment provider&rsquo;s secure page.</p>
    </form>
  );
}
