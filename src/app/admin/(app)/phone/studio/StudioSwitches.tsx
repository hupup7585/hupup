"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Segmented from "@/components/Segmented";
import { SwitchConfirm } from "@/components/staff/SwitchConfirm";
import { studioSwitchAction } from "./actions";

/** The Recording Studio switches (every one Off to start). Record by Phone costs money and asks for the safety check. */
export type StudioSwitch = { key: string; label: string; help: string; on: boolean; needsStudio?: boolean; cost?: string };

export function StudioSwitches({ switches, guard, phrase, phoneLabel }: { switches: StudioSwitch[]; guard: boolean; phrase: string; phoneLabel: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <section className="card mb-4 grid gap-3 p-4 text-sm" data-studio-switches>
      <h2 className="text-xl font-black">Recording Studio Switches</h2>
      {switches.map((s) => (
        <div key={s.key} className="grid gap-1" data-studio-switch={s.key}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <b>{s.label}</b> <span className="text-muted">{s.on ? "On." : "Off."} {s.help}{s.cost ? ` Cost: ${s.cost}` : ""}</span>
            </div>
            <Segmented
              on={s.on}
              disabled={pending}
              confirmOn={s.cost ? `Turn on ${s.label}? ${s.cost}` : undefined}
              onChange={(next) => {
                const box = document.querySelector(`[data-studio-switch="${s.key}"] [data-switch-confirm]`);
                const val = (n: string) => (box?.querySelector(`input[name="${n}"]`) as HTMLInputElement | null)?.value ?? "";
                start(async () => {
                  const r = await studioSwitchAction(s.key, next, { code: val("switchCode"), typed: val("switchTyped") });
                  setMsg(r.ok ? { ok: true, message: `${s.label} is ${next ? "on" : "off"}.` } : r);
                  if (r.ok) router.refresh();
                });
              }}
              ariaLabel={s.label}
              data-switch={s.key}
            />
          </div>
          {s.key === "studioPhoneRecordOn" && guard && !s.on && <SwitchConfirm sw="studioPhoneRecordOn" label={phoneLabel} phrase={phrase} />}
        </div>
      ))}
      {msg && <p role="status" className={`text-xs font-semibold ${msg.ok ? "text-navy" : "text-[#b3261e]"}`}>{msg.message}</p>}
    </section>
  );
}
