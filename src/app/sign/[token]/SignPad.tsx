"use client";
import { useEffect, useRef, useState } from "react";

/** W2: a box to draw a signature with a finger or mouse; the picture goes into the form as a PNG. */
export default function SignPad({ label, clear, required }: { label: string; clear: string; required: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [data, setData] = useState("");
  const drawing = useRef(false);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    g.lineWidth = 2.5;
    g.lineCap = "round";
    g.strokeStyle = "#111";
    const at = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height] as const;
    };
    const down = (e: PointerEvent) => {
      drawing.current = true;
      c.setPointerCapture(e.pointerId);
      const [x, y] = at(e);
      g.beginPath();
      g.moveTo(x, y);
    };
    const move = (e: PointerEvent) => {
      if (!drawing.current) return;
      const [x, y] = at(e);
      g.lineTo(x, y);
      g.stroke();
    };
    const up = () => {
      if (!drawing.current) return;
      drawing.current = false;
      setData(c.toDataURL("image/png"));
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointerleave", up);
    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointerleave", up);
    };
  }, []);
  const wipe = () => {
    const c = ref.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setData("");
  };
  return (
    <div className="mt-4" data-sign-pad>
      <label className="block text-sm font-semibold" htmlFor="sign-pad">{label}</label>
      <canvas id="sign-pad" ref={ref} width={600} height={180} className="mt-1 w-full touch-none rounded-lg border border-gray-400 bg-white" aria-label={label} />
      <input type="hidden" name="signature" value={data} />
      {required && <input type="text" required value={data ? "1" : ""} onChange={() => undefined} className="sr-only" tabIndex={-1} aria-hidden="true" />}
      <button type="button" onClick={wipe} className="mt-1 text-sm underline">{clear}</button>
    </div>
  );
}
