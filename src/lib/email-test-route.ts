/** O41 (Phase 1; Website-First p9 "test recipient"): where an email really goes while the email test address is set. */
export function emailTestRoute(to: string, subject: string, kind: string | undefined, testTo: unknown): { to: string; subject: string; test: boolean } {
  const t = String(testTo ?? "").trim();
  if (!t || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) || kind === "code") return { to, subject, test: false };
  return { to: t, subject: `[Test, for ${to}] ${subject}`, test: true };
}
