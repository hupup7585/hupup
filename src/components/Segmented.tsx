"use client";

import { createContext, useContext, useId, useRef, useState } from "react";

/**
 * Decided item A4 (Abraham, Nov 29, 2026): the two-button pill is the style (the default). The listed alternative, one
 * global setting (switchStyle, All Settings, System): "toggle", a sliding knob switch with "On" / "Off" beside it.
 * Two-way choices with their own labels (e.g. Email | Text) always stay pills.
 */
export type SwitchStyle = "pill" | "toggle";
export const SwitchStyleContext = createContext<SwitchStyle>("pill");
export function SwitchStyleProvider({ value, children }: { value: SwitchStyle; children: React.ReactNode }) {
  return <SwitchStyleContext.Provider value={value}>{children}</SwitchStyleContext.Provider>;
}

/**
 * The one switch for all of Admin (Abraham, Nov 29, 2026, 8:09 PM: "like the Chat / Code switch in Claude"): two options
 * side by side in one small rounded light-gray pill; the chosen one is a raised white rounded button with the Hup Up
 * dark blue text, the other is flat gray text. One tap on the other side switches it. Same height as a button, no knob.
 * Keyboard and screen readers: a radio group (arrow keys move and choose, Tab enters the chosen side).
 *
 * In a form it sends what a checkbox sends: `name` = `value` ("on") when On, nothing when Off (so every Save action
 * works as before). With `onChange` it works without a form. `confirm`: the words of an "Are you sure?" before
 * switching to that side (kept where a switch already asks).
 */
export type SegmentedProps = {
  /** The form field name (sent like a checkbox) */
  name?: string;
  value?: string;
  /** Uncontrolled start (forms) */
  defaultOn?: boolean;
  /** Controlled */
  on?: boolean;
  onChange?: (on: boolean) => void;
  /** The two labels, the first is the "on" side (default "On" | "Off"; a two-way choice: e.g. ["Email", "Text"]) */
  labels?: [string, string];
  disabled?: boolean;
  /** Screen-reader name for the group (the setting's name) */
  ariaLabel?: string;
  /** "Are you sure?" words before switching on / off (null: no question) */
  confirmOn?: string | null;
  confirmOff?: string | null;
  className?: string;
  "data-switch"?: string;
};

export default function Segmented(props: SegmentedProps) {
  const [inner, setInner] = useState(Boolean(props.defaultOn));
  const on = props.on ?? inner;
  const id = useId();
  const refs = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
  const [first, second] = props.labels ?? ["On", "Off"];
  const pick = (next: boolean) => {
    if (props.disabled || next === on) return;
    const ask = next ? props.confirmOn : props.confirmOff;
    if (ask && typeof window !== "undefined" && !window.confirm(ask)) return;
    if (props.on === undefined) setInner(next);
    props.onChange?.(next);
  };
  const key = (e: React.KeyboardEvent) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const next = e.key === "Home" ? true : e.key === "End" ? false : !on;
      pick(next);
      refs[next ? 0 : 1].current?.focus();
    }
  };
  const style = useContext(SwitchStyleContext);
  if (style === "toggle" && !props.labels) {
    return (
      <span className={`inline-flex items-center gap-2 ${props.className ?? ""}`} data-switch={props["data-switch"] ?? props.name ?? ""} data-on={on ? "1" : "0"} data-switch-style="toggle">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={props.ariaLabel}
          disabled={props.disabled}
          onClick={() => pick(!on)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${on ? "bg-navy" : "bg-[#CBD0D8]"} focus:outline-none focus-visible:ring-2 focus-visible:ring-sky disabled:cursor-not-allowed disabled:opacity-60`}
        >
          <span aria-hidden className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition ${on ? "translate-x-5" : "translate-x-0.5"}`} />
        </button>
        <span aria-hidden className="text-sm font-semibold text-navy">{on ? first : second}</span>
        {props.name && on && <input type="hidden" name={props.name} value={props.value ?? "on"} />}
      </span>
    );
  }
  const side = (isOn: boolean, label: string, i: number) => {
    const chosen = on === isOn;
    return (
      <button
        key={i}
        ref={refs[i]}
        type="button"
        role="radio"
        aria-checked={chosen}
        tabIndex={chosen ? 0 : -1}
        disabled={props.disabled}
        onClick={() => pick(isOn)}
        onKeyDown={key}
        className={`min-w-[3.25rem] rounded-full px-3.5 py-1 text-sm font-semibold transition ${
          chosen ? "bg-white text-navy shadow-sm ring-1 ring-black/10" : "bg-transparent text-[#6b7280] hover:text-navy"
        } focus:outline-none focus-visible:ring-2 focus-visible:ring-sky disabled:cursor-not-allowed disabled:opacity-60`}
        data-side={isOn ? "on" : "off"}
      >
        {label}
      </button>
    );
  };
  return (
    <span className={`inline-flex items-center ${props.className ?? ""}`} data-switch={props["data-switch"] ?? props.name ?? ""} data-on={on ? "1" : "0"}>
      <span role="radiogroup" aria-label={props.ariaLabel} aria-labelledby={props.ariaLabel ? undefined : undefined} id={id} className="inline-flex gap-0.5 rounded-full bg-[#ECEEF2] p-0.5">
        {side(true, first, 0)}
        {side(false, second, 1)}
      </span>
      {props.name && on && <input type="hidden" name={props.name} value={props.value ?? "on"} />}
    </span>
  );
}
