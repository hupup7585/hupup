"use client";

import { useRef, useState, useTransition } from "react";
import { signatureAction } from "./actions";

/** Deep check A-19: the customer signs with a finger on the driver's phone, under the Owner's approved words. */
export default function SignaturePad({ orderId, words, signed, stop = "delivery" }: { orderId: number; words: string; signed: boolean; stop?: "delivery" | "pickup" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(signed ? { ok: true, message: "Signed." } : null);
  const [pending, start] = useTransition();
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) * e.currentTarget.width) / r.width, ((e.clientY - r.top) * e.currentTarget.height) / r.height] as const;
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    const c = e.currentTarget.getContext("2d")!;
    c.lineWidth = 3;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(...pos(e));
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const c = e.currentTarget.getContext("2d")!;
    c.lineTo(...pos(e));
    c.stroke();
  };
  const clear = () => ref.current?.getContext("2d")?.clearRect(0, 0, ref.current.width, ref.current.height);
  const save = () =>
    start(async () => {
      const blob = await new Promise<Blob | null>((ok) => ref.current?.toBlob(ok, "image/png"));
      const fd = new FormData();
      fd.set("orderId", String(orderId));
      fd.set("stop", stop);
      fd.set("name", name);
      if (blob) fd.set("signature", blob, "signature.png");
      setMsg(await signatureAction(fd));
    });
  return (
    <details className="no-print mt-2 rounded-xl border border-line p-3" data-signature-pad={stop} open={!signed}>
      <summary className="cursor-pointer font-bold">Customer Signature{signed ? " (Signed)" : ""}</summary>
      <p className="mt-2 text-sm" data-signature-words>{words}</p>
      <input className="input mt-2" placeholder="Customer's name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Customer's name" />
      <canvas ref={ref} width={600} height={200} className="mt-2 w-full touch-none rounded border border-line bg-white" onPointerDown={down} onPointerMove={move} onPointerUp={() => (drawing.current = false)} onPointerLeave={() => (drawing.current = false)} aria-label="Sign here" />
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-ghost" onClick={clear}>Clear</button>
        <button type="button" className="btn-dark" disabled={pending} onClick={save}>Save Signature</button>
      </div>
      {msg && <p className={`mt-2 text-sm font-semibold ${msg.ok ? "text-navy" : "text-coral"}`}>{msg.message}</p>}
    </details>
  );
}
