"use client";
import { useEffect, useState } from "react";

/** Coverage A716/A710 (switch siteVisitorCityOn, Off): a line about where we deliver, for this visitor's town. */
export default function VisitorCityLine() {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/visitor-city", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { line?: string | null } | null) => live && setLine(j?.line ?? null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!line) return null;
  return (
    <p role="status" data-visitor-city className="mx-auto max-w-6xl px-4 pt-6 text-lg font-semibold sm:px-6">
      {line}
    </p>
  );
}
