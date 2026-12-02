"use client";

import { useEffect, useRef, useState } from "react";
import { Calculator as CalcIcon, Delete, X } from "lucide-react";
import { START, keyFor, press, screen, type CalcState, type Key } from "@/lib/calculator";
import QuoteCalc from "@/components/QuoteCalc";

/**
 * Plain calculator (Abraham, Dec 1, 2026, 4:07 PM ET). A button in the Admin menu (and the phone's top bar) opens a
 * small panel over the page, so the page stays open underneath. Mouse, touch and the keyboard. It saves nothing.
 */
const KEYS: [Key, string, string?][][] = [
  [["C", "C", "Clear all"], ["back", "⌫", "Backspace"], ["%", "%", "Percent"], ["÷", "÷", "Divide"]],
  [["7", "7"], ["8", "8"], ["9", "9"], ["x", "×", "Multiply"]],
  [["4", "4"], ["5", "5"], ["6", "6"], ["-", "−", "Minus"]],
  [["1", "1"], ["2", "2"], ["3", "3"], ["+", "+", "Plus"]],
  [["neg", "+/−", "Plus or minus"], ["0", "0"], [".", ".", "Decimal point"], ["=", "=", "Equals"]],
];

export function CalculatorPanel({ onClose, quote = false }: { onClose: () => void; quote?: boolean }) {
  const [s, setS] = useState<CalcState>(START);
  // Quote mode (Abraham, Dec 1, 2026, 4:08 PM ET): Owner and Secretary
  const [mode, setMode] = useState<"plain" | "quote">("plain");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    if (mode !== "plain") return; // the quote mode's boxes take the typing
    const onKey = (e: KeyboardEvent) => {
      // typing in a box on the page underneath is left alone
      const t = e.target as HTMLElement | null;
      if (t && t !== box.current && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && s === START) return onClose();
      const k = keyFor(e.key);
      if (!k) return;
      e.preventDefault();
      setS((x) => press(x, k));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, s, mode]);
  return (
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-label="Calculator"
      data-calculator
      className={`no-print fixed bottom-4 right-4 z-50 ${mode === "quote" ? "w-[min(24rem,calc(100vw-2rem))]" : "w-[min(20rem,calc(100vw-2rem))]"} max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-navy p-3 text-white shadow-2xl outline-none`}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold"><CalcIcon className="h-4 w-4" aria-hidden /> Calculator</span>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Close calculator">
          <X className="h-5 w-5" />
        </button>
      </div>
      {quote && (
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-white/10 p-1 text-sm font-bold" role="tablist">
          {(["plain", "quote"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} data-calc-mode={m} className={`rounded-lg py-1.5 ${mode === m ? "bg-white text-navy" : "text-white/80 hover:bg-white/10"}`}>
              {m === "plain" ? "Calculator" : "Quote"}
            </button>
          ))}
        </div>
      )}
      {mode === "quote" ? <QuoteCalc /> : <>
      <div className="mb-3 rounded-xl bg-white px-3 py-2 text-right text-navy">
        <div className="min-h-5 truncate text-sm text-muted" data-calc-tape>{s.tape || " "}</div>
        <div className="truncate text-4xl font-bold tabular-nums" data-calc-screen aria-live="polite">{screen(s)}</div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {KEYS.flat().map(([k, label, name]) => (
          <button
            key={k}
            type="button"
            data-calc-key={k}
            aria-label={name ?? label}
            onClick={() => setS((x) => press(x, k))}
            className={`h-12 select-none rounded-xl text-xl font-bold transition active:scale-95 ${k === "=" ? "bg-sun text-navy hover:brightness-95" : /^[0-9.]$|^neg$/.test(k) ? "bg-white/15 hover:bg-white/25" : "bg-sky/30 hover:bg-sky/40"}`}
          >
            {k === "back" ? <Delete className="mx-auto h-5 w-5" aria-hidden /> : label}
          </button>
        ))}
      </div>
      </>}
    </div>
  );
}

/** The menu button and its panel. `bar`: the small round button for the phone's top bar. */
export default function CalculatorButton({ bar = false, quote = false }: { bar?: boolean; quote?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {bar ? (
        <button type="button" onClick={() => setOpen(!open)} className="rounded-lg p-2 hover:bg-white/10" aria-label="Calculator" aria-expanded={open} data-calculator-button>
          <CalcIcon className="h-6 w-6" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-calculator-button className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold text-white/75 transition hover:bg-white/5 hover:text-white">
          <CalcIcon className="h-4 w-4" aria-hidden /> Calculator
        </button>
      )}
      {open && <CalculatorPanel quote={quote} onClose={() => setOpen(false)} />}
    </>
  );
}
