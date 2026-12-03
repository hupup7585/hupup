"use client";

import { useState, useTransition } from "react";
import { payGiftCardAction } from "./actions";

/** Payments A97 (Off to start): the gift card box, shown only with the switch On and the Owner's approved words. */
export default function GiftCardBox({ orderId, token, words, dueText }: { orderId: number; token: string; words: string; dueText: string }) {
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <section data-gift-card-box className="mt-4 rounded-lg border border-hu-deep/15 px-3 py-2 text-sm">
      <p>{words}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="block font-semibold">Gift Card Code</span>
          <input className="input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
        </label>
        <label className="block">
          <span className="block font-semibold">Amount</span>
          <input className="input" value={amount} placeholder={dueText} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </label>
        <button
          type="button"
          className="btn-secondary"
          disabled={pending || !code.trim()}
          onClick={() =>
            start(async () => {
              const r = await payGiftCardAction(orderId, token, code, amount);
              setMsg(r);
              if (r.ok) setTimeout(() => location.reload(), 1200);
            })
          }
        >
          {pending ? "Working..." : "Use Gift Card"}
        </button>
      </div>
      {msg && <p className={`mt-2 font-semibold ${msg.ok ? "text-[#1F7A3A]" : "text-[#B42318]"}`}>{msg.message}</p>}
    </section>
  );
}
