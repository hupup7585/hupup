"use client";

import type { ReactNode } from "react";

/**
 * Deep check Nov 30 11:58 B21: the phone-size menu (a <details>) stayed open over the page after tapping one of its
 * links (they jump within the same page). A tap on a link inside closes it; the menu still opens without JavaScript.
 */
export function closeOnLink(target: Pick<Element, "closest">, wrapper: Pick<Element, "closest">) {
  if (!target.closest("a")) return false;
  const menu = wrapper.closest("details");
  if (!menu) return false;
  menu.removeAttribute("open");
  return true;
}

export function MobileMenuClose({ children }: { children: ReactNode }) {
  return (
    <div onClick={(e) => void closeOnLink(e.target as Element, e.currentTarget)}>
      {children}
    </div>
  );
}
