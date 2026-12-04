"use client";
import { useEffect, useState } from "react";

/** New plan (switch siteAnnouncementStyle = popup): the announcement in a small window, once per visit (no cookie). */
export default function AnnouncementPopup({ text, close }: { text: string; close: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem("hu-announcement") === text;
    } catch {}
    setOpen(!seen);
  }, [text]);
  const shut = () => {
    try {
      sessionStorage.setItem("hu-announcement", text);
    } catch {}
    setOpen(false);
  };
  /* Audit Dec 4: a modal window also closes with the Escape key (keyboard users). */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") shut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, text]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-4" data-announcement-popup onClick={shut}>
      <div role="dialog" aria-modal="true" aria-labelledby="hu-announcement-text" className="max-w-md rounded-3xl border-2 border-hu-deep bg-hu-yellow p-6 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p id="hu-announcement-text" className="text-xl font-bold text-hu-deep">{text}</p>
        <button type="button" autoFocus onClick={shut} className="mt-5 rounded-full bg-hu-deep px-6 py-2 font-bold text-white">{close}</button>
      </div>
    </div>
  );
}
