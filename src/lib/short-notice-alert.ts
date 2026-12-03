/**
 * New-plan item A50 (Complete Rental System A-50, Dec 3, 2026): an Owner alert when a paid order's day begins within
 * the hours set (shortNoticeHours, 24 to start), so a last-minute booking is seen at once. Owner alerts >
 * "short_notice_order" is Off until the Owner turns it on; by email it is free, by text each alert is one text
 * (about $0.011). The Owner already gets every paid order; this adds a separate, clearly marked alert.
 */
export function shortNoticeHoursOf(v: unknown): number {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 72 ? n : 24;
}

/** Midnight (New York) at the start of a YYYY-MM-DD day. */
export function dayStartNY(day: string): Date {
  const noon = new Date(`${day}T12:00:00Z`);
  const ny = new Date(noon.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const offsetMs = noon.getTime() - ny.getTime(); // New York is behind UTC by this much
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + offsetMs);
}

/** Is this day short notice: does it begin (or has it begun) within `hours` of now? */
export function isShortNotice(day: string, hours: number, now = new Date()): boolean {
  return dayStartNY(day).getTime() - now.getTime() < hours * 3_600_000;
}

/** Called after a paid order's notices; never throws (the order and its other messages are not affected). */
export async function shortNoticeAlert(orderNumber: string, days: string[], now = new Date()): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const hours = shortNoticeHoursOf(((await getSettings()) as unknown as Record<string, unknown>).shortNoticeHours);
    const soon = days.filter((d) => isShortNotice(d, hours, now));
    if (!soon.length) return false;
    const { ownerAlertEmail } = await import("@/lib/owner-alert-routes");
    const { dateFor } = await import("@/lib/message-dates");
    const dateOf = await dateFor("owner_paid");
    const when = soon.map((d) => dateOf(d)).join(" and ");
    const r = await ownerAlertEmail("short_notice_order", process.env.ADMIN_EMAIL || "", `Short-notice order #${orderNumber} for ${when}`, `Order #${orderNumber} was just paid for ${when}, less than ${hours} hours away. Please check the delivery and the equipment are ready.`, { hold: "ownerOrder" });
    return r.sent;
  } catch (e) {
    console.error("[short notice] alert failed:", (e as Error).message);
    return false;
  }
}
