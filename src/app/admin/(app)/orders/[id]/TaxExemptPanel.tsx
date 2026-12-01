"use client";

import { useState, useTransition } from "react";
import { sendCertificateFormAction, setTaxExemptAction, uploadExemptFileAction, type ActionResult } from "../actions";
import { CERTIFICATE_MISSING, EXEMPT_DETAILS, EXEMPT_EXPLAIN, SEND_FORM_EXPLAIN } from "@/lib/tax-exempt-words";

/**
 * Tax exempt on a saved order (Abraham, Nov 26, 2026, 9:56 / 9:57 PM; Nov 29, 5:32 and 5:37 PM): the box (no sales
 * tax), the 6-digit exempt organization number, the certificate file (PDF or photo; a government agency's purchase
 * order or other exemption document instead), and Send certificate form. Owner and Secretary.
 */
export default function TaxExemptPanel(props: { orderId: number; taxExempt: boolean; exemptNumber: string; fileName: string | null; fileHref: string | null; formSentAt: string | null; taxCents: number }) {
  const [on, setOn] = useState(props.taxExempt);
  const [number, setNumber] = useState(props.exemptNumber);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) => start(async () => setMsg(await fn()));
  const missing = props.taxExempt && !props.fileName;
  return (
    <div className="card p-5" data-tax-exempt-panel>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-bold">Tax Exempt</h2>
        {missing && <span className="rounded bg-[#C83A2F] px-2 py-0.5 text-xs font-bold text-white" data-certificate-missing>{CERTIFICATE_MISSING}</span>}
      </div>
      <label className="flex items-start gap-2 text-sm font-semibold">
        <input type="checkbox" className="mt-1" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>
          Tax Exempt
          <span className="block text-xs font-normal text-muted">{EXEMPT_EXPLAIN}</span>
        </span>
      </label>
      {on && (
        <label className="mt-2 block">
          <span className="label">Exempt Organization Number (6 Digits)</span>
          <input className="input" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="EX-123456" />
        </label>
      )}
      {(on !== props.taxExempt || number !== props.exemptNumber) && (
        <button className="btn-dark mt-3" disabled={pending} onClick={() => run(() => setTaxExemptAction(props.orderId, on, on ? number : ""))}>
          {on ? "Save: No Sales Tax" : "Save: Charge Sales Tax Again"}
        </button>
      )}
      {props.taxExempt && (
        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <p className="text-xs text-muted">{EXEMPT_DETAILS}</p>
          <div className="text-sm">
            <b>Certificate:</b>{" "}
            {props.fileName ? (
              props.fileHref ? (
                <a href={props.fileHref} target="_blank" rel="noopener noreferrer" className="underline">{props.fileName}</a>
              ) : (
                props.fileName
              )
            ) : (
              <span className="font-bold text-[#C83A2F]">not attached yet</span>
            )}
          </div>
          <form action={(fd) => run(() => uploadExemptFileAction(fd))} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="orderId" value={props.orderId} />
            <input type="file" name="file" accept="application/pdf,image/*" className="input max-w-xs" required />
            <button className="btn-ghost" disabled={pending}>{props.fileName ? "Replace the Certificate" : "Attach the Certificate"}</button>
          </form>
          <div>
            <button className="btn-ghost" disabled={pending} onClick={() => run(() => sendCertificateFormAction(props.orderId))} data-send-certificate-form>
              Send Certificate Form
            </button>
            <p className="mt-1 text-xs text-muted">{SEND_FORM_EXPLAIN}</p>
            {props.formSentAt && <p className="mt-1 text-xs text-muted">Last sent {new Date(props.formSentAt).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET.</p>}
          </div>
        </div>
      )}
      {msg && <p role="status" className={`mt-2 text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</p>}
    </div>
  );
}
