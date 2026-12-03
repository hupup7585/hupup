/**
 * Plan O68 (Dec 3, 2026; Website-First p10 "performance"): the website speed check. scripts/page-speed.mjs loads each
 * public page on a phone-sized screen and this judges the times against the Admin target (pageLoadTargetSeconds,
 * blank = no target, as today; open question for Abraham: 2 seconds, 3 seconds or none). Free: no outside service.
 */
export const SPEED_PAGES = ["/", "/rentals", "/faq", "/contact", "/terms", "/privacy", "/sms-terms"] as const;

export function targetSecondsOf(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 10 ? n : null;
}

/** off: the page is switched off on this site (404), so it is listed but not judged. */
export type SpeedResult = { path: string; ms: number | null; error?: string; off?: boolean };
export type SpeedLine = SpeedResult & { slow: boolean };

/** Each page with "slow" when over the target (a page that did not load is always slow); a summary line. */
export function judgeSpeed(results: SpeedResult[], target: number | null): { lines: SpeedLine[]; summary: string } {
  const lines = results.map((r) => ({ ...r, slow: !r.off && (r.ms === null || (target !== null && r.ms > target * 1000)) }));
  const slow = lines.filter((l) => l.slow).length;
  const checked = lines.filter((l) => !l.off).length;
  const summary =
    target === null
      ? `${checked} pages checked; no target set${slow ? `; ${slow} did not load` : ""}.`
      : slow
        ? `${slow} of ${checked} pages slower than ${target} seconds (or not loading).`
        : `All ${checked} pages load within ${target} seconds.`;
  return { lines, summary };
}
