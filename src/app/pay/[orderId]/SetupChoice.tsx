"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setSetupAction } from "./actions";

/**
 * Setup on the pay page (Abraham, Dec 1, 2026): one box with the Owner's Setup service name and price from Admin, exactly
 * (for example "Setup $50.00"); no other words. Ticking it saves the choice and shows the page again with Setup as its
 * own line and the new Total due.
 */
export default function SetupChoice({ orderId, token, label, chosen }: { orderId: number; token: string; label: string; chosen: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(chosen);
  const [pending, start] = useTransition();
  return (
    <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border-2 border-hu-deep/15 p-3 text-base font-semibold" data-setup-choice>
      <input
        type="checkbox"
        name="setup"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const wanted = e.target.checked;
          setOn(wanted);
          start(async () => {
            const r = await setSetupAction(orderId, token, wanted);
            if (!r.ok) setOn(!wanted);
            router.refresh();
          });
        }}
        className="mt-1 h-5 w-5 shrink-0 accent-hu-deep"
      />
      <span>{label}</span>
    </label>
  );
}
