"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Camera, CheckCircle2, Clock, MessageSquareText, Phone, Truck } from "lucide-react";
import { DELIVERY_TEMPLATES } from "@/lib/delivery-templates";
import { markDoneAction, requestFreeTextAction, runningLateAction, sendTemplateAction, stageAction, uploadPhotoAction } from "./actions";

/** Shrink a phone photo to at most 1600 pixels on the long side, as a JPEG (keeps uploads small and inside the free tier). */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Could not read that photo."))), "image/jpeg", 0.82));
}

/** `labels`: the stage names in the Owner's words (Settings > Wording, Delivery stage names), from the server page. */
/** `choices`: the driver's list from Messages and triggers > Templates (order, on/off, the Owner's own); today's list if not given. */
/** `stagesOff` (item 44): stages the Owner turned off in Settings > Statuses hide their buttons. */
/** `extraStages` (new plan WF-8-7): the extra driver steps for this stop while More Driver Steps is on; none = today. */
/** `freeText` (decided item A42, Off): a message of their own, sent once the Owner approves it. */
/** New plan EA-13: a fresh id for each button press, so the server does a press sent twice only once (driverActionIdsOn). */
const pressId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

export default function StopActions({ orderId, phone, stop, done, stage, labels, choices, stagesOff, extraStages, stepsDone, freeText, photoTypes, problemKinds, runningLate }: { orderId: number; phone: string | null; stop: "delivery" | "pickup"; done: boolean; stage?: string; labels?: Record<string, string>; choices?: { key: string; label: string }[]; stagesOff?: string[]; extraStages?: string[]; stepsDone?: string[]; freeText?: boolean; photoTypes?: Record<string, string>; problemKinds?: Record<string, string>; runningLate?: { minutes: number[] | null } }) {
  const [own, setOwn] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = choices ?? Object.entries(DELIVERY_TEMPLATES).map(([key, t]) => ({ key, label: t.label }));
  const first = stop === "delivery" ? "on_the_way" : "pickup_reminder";
  const [tpl, setTpl] = useState<string>(list.some((c) => c.key === first) ? first : (list[0]?.key ?? ""));
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [photoType, setPhotoType] = useState<string>("setup"); // new plan CR-12-9 (photoTypesOn, Off)
  const [problemKind, setProblemKind] = useState<string>("other"); // new plan CR-2-9 (problemTypesOn, Off)
  const [late, setLate] = useState<number | null>(runningLate?.minutes?.[0] ?? null); // delivery idea #5 (runningLateButton, Off)
  const [pending, start] = useTransition();
  return (
    <div className="no-print mt-3 space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_auto]">
        {phone ? (
          <a href={`tel:${phone}`} className="btn-ghost">
            <Phone className="h-4 w-4" aria-hidden /> {labels?.call ?? "Call"}
          </a>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <select aria-label="Message to send" className="input" value={tpl} onChange={(e) => setTpl(e.target.value)}>
            {list.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn-ghost shrink-0" disabled={pending} onClick={() => start(async () => setMsg(await sendTemplateAction(orderId, tpl, pressId())))}>
            <MessageSquareText className="h-4 w-4" aria-hidden /> {labels?.sendTemplate ?? "Send template text"}
          </button>
        </div>
        {photoTypes && (
          <select aria-label="Photo Type" className="input w-auto" value={photoType} onChange={(e) => setPhotoType(e.target.value)} data-photo-type>
            {Object.entries(photoTypes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
        <label className={`btn-ghost cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`} data-add-photo>
          <Camera className="h-4 w-4" aria-hidden /> {labels?.addPhoto ?? "Add photo"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              start(async () => {
                try {
                  const form = new FormData();
                  form.set("orderId", String(orderId));
                  form.set("stop", stop);
                  form.set("photo", await shrink(f), "photo.jpg");
                  if (photoTypes) form.set("photoType", photoType);
                  form.set("actionId", pressId());
                  setMsg(await uploadPhotoAction(form));
                } catch (err) {
                  setMsg({ ok: false, message: (err as Error).message });
                }
              });
            }}
          />
        </label>
      </div>
      {/* Delivery idea #5 (runningLateButton, empty = Off): one tap sends the Running Late words */}
      {runningLate && !done && (
        <div className="flex gap-2" data-running-late>
          {runningLate.minutes && (
            <select aria-label="Minutes Late" className="input w-auto" value={late ?? ""} onChange={(e) => setLate(Number(e.target.value))}>
              {runningLate.minutes.map((m) => <option key={m} value={m}>{m} Minutes</option>)}
            </select>
          )}
          <button type="button" className="btn-ghost flex-1" disabled={pending} onClick={() => start(async () => setMsg(await runningLateAction(orderId, stop, runningLate.minutes ? late : null)))}>
            <Clock className="h-4 w-4" aria-hidden /> Running Late
          </button>
        </div>
      )}
      {!done && stage !== "out_for_delivery" && stage !== "out_for_pickup" && !stagesOff?.includes(stop === "delivery" ? "out_for_delivery" : "out_for_pickup") && (
        <button type="button" className="btn-ghost w-full" data-stage-out disabled={pending} onClick={() => start(async () => setMsg(await stageAction(orderId, stop, stop === "delivery" ? "out_for_delivery" : "out_for_pickup", undefined, pressId())))}>
          <Truck className="h-4 w-4" aria-hidden /> {stop === "delivery" ? (labels?.out_for_delivery ?? "Out for delivery") : (labels?.out_for_pickup ?? "Out for pickup")}
        </button>
      )}
      {extraStages && extraStages.length > 0 && (
        <div className="flex flex-wrap gap-2" data-extra-stages>
          {extraStages
            .filter((s) => ((s === "returned" || s === "inspected") === done) && s !== stage && !stepsDone?.includes(s))
            .map((s) => (
              <button key={s} type="button" className="btn-ghost flex-1 text-sm" disabled={pending} onClick={() => start(async () => setMsg(await stageAction(orderId, stop, s as never, undefined, pressId())))} data-extra-stage={s}>
                {labels?.[s] ?? s}
              </button>
            ))}
        </div>
      )}
      <button type="button" className="btn-dark w-full" disabled={pending || done} onClick={() => start(async () => setMsg(await markDoneAction(orderId, stop, pressId())))}>
        <CheckCircle2 className="h-4 w-4" aria-hidden /> {done ? (stop === "delivery" ? (labels?.delivered ?? "Delivered") : (labels?.picked_up ?? "Picked up")) : stop === "delivery" ? (labels?.markDelivered ?? "Mark delivered") : (labels?.markPickedUp ?? "Mark picked up")}
      </button>
      {problem === null ? (
        <button type="button" className="btn-ghost w-full text-[#b3261e]" data-stage-problem disabled={pending} onClick={() => setProblem("")}>
          <AlertTriangle className="h-4 w-4" aria-hidden /> {labels?.reportProblem ?? "Report a problem"}
        </button>
      ) : (
        <div className="space-y-2">
          {problemKinds && (
            <select aria-label="Kind of Problem" className="input" value={problemKind} onChange={(e) => setProblemKind(e.target.value)} data-problem-kind>
              {Object.entries(problemKinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          )}
          <textarea aria-label="What is the problem" className="input" rows={2} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder={labels?.problemHint ?? "What happened? For example: no one home, wrong address, item damaged"} />
          <button type="button" className="btn-dark w-full" disabled={pending} onClick={() => (!problem.trim() ? setMsg({ ok: false, message: "Type what went wrong first." }) : start(async () => { const r = await stageAction(orderId, stop, "problem", problem, pressId(), problemKinds ? problemKind : undefined); setMsg(r); if (r.ok) setProblem(null); }))}>
            {labels?.sendToOffice ?? "Send to the office"}
          </button>
        </div>
      )}
      {freeText && (own === null ? (
        <button type="button" className="btn-ghost w-full" data-free-text disabled={pending} onClick={() => setOwn("")}>
          <MessageSquareText className="h-4 w-4" aria-hidden /> Write Your Own Message
        </button>
      ) : (
        <div className="space-y-2" data-free-text-box>
          <textarea aria-label="Your message to the customer" className="input" rows={2} maxLength={320} value={own} onChange={(e) => setOwn(e.target.value)} />
          <p className="text-xs text-muted">The Owner reads it first; the customer gets it once the Owner approves it.</p>
          <button type="button" className="btn-dark w-full" disabled={pending} onClick={() => start(async () => { const r = await requestFreeTextAction(orderId, own); setMsg(r); if (r.ok) setOwn(null); })}>
            Send to the Owner for OK
          </button>
        </div>
      ))}
      {msg && <p className={`text-sm font-semibold ${msg.ok ? "text-navy" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </div>
  );
}
