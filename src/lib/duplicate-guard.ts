import { and, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O42 (Phase 1; Complete Rental System p17 "the same order event never sends the same message twice"): with
 * "duplicateGuardMinutes" above 0, the same words to the same number or address within that many minutes are not sent
 * again (a double click, a job run twice, a webhook repeated). 0 (the default) = today. Sign-in and switch codes,
 * and a picture text resent as plain words, are never stopped.
 */
export function guardMinutes(v: unknown): number {
  const n = Number(String(v ?? "0").trim());
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 1440) : 0;
}

async function minutes(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  return guardMinutes(((await getSettings()) as unknown as Record<string, unknown>).duplicateGuardMinutes);
}

const NEVER_STOPPED = new Set(["login_code", "switch_code"]);

/** A text already sent (or waiting) with the same words and the same pictures to this number within the minutes set, or
 * null (audit Dec 3, 2026: two catalog pictures with the same caption are different texts). */
export async function duplicateText(to: string, body: string, event: string | null | undefined, now = new Date(), mediaUrls: string[] = []): Promise<Date | null> {
  if (NEVER_STOPPED.has(String(event))) return null;
  const m = await minutes();
  if (!m) return null;
  const [row] = await db
    .select({ at: schema.messages.createdAt })
    .from(schema.messages)
    .where(and(eq(schema.messages.direction, "out"), eq(schema.messages.toNumber, to), eq(schema.messages.body, body), sql`${schema.messages.mediaUrls} = ${JSON.stringify(mediaUrls)}::jsonb`, inArray(schema.messages.status, ["queued", "submitting", "sending", "sent", "delivered", "held", "scheduled", "dev"]), gt(schema.messages.createdAt, new Date(now.getTime() - m * 60_000))))
    .limit(1);
  return row?.at ?? null;
}

/** An email already sent with the same subject and words to this address within the minutes set, or null. */
export async function duplicateEmail(to: string, subject: string, body: string, kind: string | undefined, now = new Date(), files = 0): Promise<Date | null> {
  if (kind === "code") return null;
  // audit Dec 3, 2026: an email with its own file (an updated invoice has the same words and a new PDF) is never
  // stopped; the catalog PDF is the same file every time, so catalog emails still are
  if (files > 0 && kind !== "catalog") return null;
  const m = await minutes();
  if (!m) return null;
  // audit Dec 3, 2026: while the email test address is set, the sent copy is kept under the test address and the
  // "[Test, for ...]" subject, so the check looks for it the same way
  const { getSettings } = await import("@/lib/settings");
  const { emailTestRoute } = await import("@/lib/email-test-route");
  const route = emailTestRoute(to, subject, kind, ((await getSettings()) as unknown as Record<string, unknown>).emailTestOnlyTo);
  const [row] = await db
    .select({ at: schema.inboxReplies.createdAt })
    .from(schema.inboxReplies)
    .where(and(eq(schema.inboxReplies.toAddress, route.to), eq(schema.inboxReplies.subject, route.subject), eq(schema.inboxReplies.body, body), eq(schema.inboxReplies.sent, true), ne(schema.inboxReplies.kind, "code"), gt(schema.inboxReplies.createdAt, new Date(now.getTime() - m * 60_000))))
    .limit(1);
  return row?.at ?? null;
}

export const DUPLICATE_NOTE = "Not sent: the same message went to them a few minutes ago.";
