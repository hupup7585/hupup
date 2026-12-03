"use client";
import { useEffect, useState } from "react";
import { LEAD_PAGES_KEY } from "@/lib/lead-pages";

/** Coverage A493: the form's hidden count of pages seen (empty when nothing was counted). */
export default function LeadPagesField() {
  const [n, setN] = useState("");
  useEffect(() => {
    try {
      setN(sessionStorage.getItem(LEAD_PAGES_KEY) ?? "");
    } catch {
      setN("");
    }
  }, []);
  return <input type="hidden" name="xPagesSeen" value={n} />;
}
