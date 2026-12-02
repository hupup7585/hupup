"use client";

import { useState, useTransition } from "react";
import { editCustomerCardAction } from "./customer-card-actions";
import type { CustomerCardInput } from "@/lib/customer-card-edit";

/** Customer card Edit (Message 82 item 3): first and last name, phone, email, delivery address and instructions. */
export default function CustomerCardEdit({ orderId, initial }: { orderId: number; initial: CustomerCardInput }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<CustomerCardInput>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const field = (k: keyof CustomerCardInput, label: string, type = "text") => (
    <label className="block">
      <span className="label">{label}</span>
      {k === "instructions" ? (
        <textarea className="input" rows={3} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      ) : (
        <input className="input" type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      )}
    </label>
  );
  if (!open)
    return (
      <button type="button" className="btn-ghost mt-3 w-full" onClick={() => setOpen(true)} data-customer-edit-button>
        Edit
      </button>
    );
  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3" data-customer-edit-form>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("firstName", "First Name")}
        {field("lastName", "Last Name")}
        {field("phone", "Phone", "tel")}
        {field("email", "Email", "email")}
      </div>
      {field("address", "Delivery Address")}
      {field("instructions", "Instructions")}
      <p className="text-xs text-muted">A new phone number has its own text consent. A new address on an unpaid order is priced again.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-dark"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await editCustomerCardAction(orderId, f);
              setMsg(r);
              if (r.ok) location.reload();
            })
          }
        >
          {pending ? "Saving..." : "Save"}
        </button>
        <button type="button" className="text-sm font-bold underline" disabled={pending} onClick={() => { setF(initial); setOpen(false); setMsg(null); }}>
          Cancel
        </button>
        {msg && <span role="status" className={`text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral"}`}>{msg.message}</span>}
      </div>
    </div>
  );
}
