"use client";

import { BILLING_EXPLAIN, BILLING_SAME_AS_DELIVERY, BILLING_SAME_AS_HOME, splitBillingAddress, type BillingInput } from "@/lib/billing-address";

/**
 * The card's billing address (Abraham, Nov 29, 2026, 8:43 / 8:44 PM), in Admin: two boxes, both empty at first, only one
 * at a time; each shows its address in small text and is hidden when that address is missing. Checked: that address
 * fills the billing fields. Neither: the billing address is typed. Unchecking clears it.
 */
export default function BillingAddressBoxes(props: { deliveryAddress: string | null; homeAddress: string | null; value: BillingInput | null; onChange: (v: BillingInput | null) => void; /** New booking: the Owner's words (Settings > Wording) */ words?: { delivery?: string; home?: string; explain?: string } }) {
  const v = props.value;
  const choice = v?.choice ?? null;
  const pick = (c: "delivery" | "home", checked: boolean) => {
    if (!checked) return props.onChange(null); // unchecking clears the filled address
    const f = splitBillingAddress(c === "delivery" ? props.deliveryAddress : props.homeAddress);
    props.onChange({ choice: c, ...f });
  };
  const typed = choice === null || choice === "typed";
  const set = (k: "street" | "city" | "state" | "zip") => (e: React.ChangeEvent<HTMLInputElement>) => props.onChange({ ...(v?.choice === "typed" ? v : {}), choice: "typed", [k]: e.target.value });
  const box = (c: "delivery" | "home", label: string, address: string | null) =>
    address?.trim() ? (
      <label className="flex items-start gap-2 text-sm" data-billing-box={c}>
        <input type="checkbox" className="mt-1" checked={choice === c} onChange={(e) => pick(c, e.target.checked)} />
        <span>
          {label}
          <span className="block text-xs text-muted">{address}</span>
        </span>
      </label>
    ) : null;
  return (
    <div className="space-y-2 rounded-lg border border-line p-3" data-billing-boxes>
      {box("delivery", props.words?.delivery || BILLING_SAME_AS_DELIVERY, props.deliveryAddress)}
      {box("home", props.words?.home || BILLING_SAME_AS_HOME, props.homeAddress)}
      <p className="text-xs text-muted">{props.words?.explain || BILLING_EXPLAIN}</p>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_4rem_5.5rem]" data-billing-fields>
        <input className="input" placeholder="Billing street" aria-label="Billing street" value={v?.street ?? ""} onChange={set("street")} readOnly={!typed} />
        <input className="input" placeholder="City" aria-label="Billing city" value={v?.city ?? ""} onChange={set("city")} readOnly={!typed} />
        <input className="input" placeholder="State" aria-label="Billing state" maxLength={2} value={v?.state ?? ""} onChange={set("state")} readOnly={!typed} />
        <input className="input" placeholder="ZIP" aria-label="Billing ZIP" inputMode="numeric" maxLength={5} value={v?.zip ?? ""} onChange={set("zip")} readOnly={!typed} />
      </div>
    </div>
  );
}
