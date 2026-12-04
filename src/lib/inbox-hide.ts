/**
 * A516 (msg-other, Dec 3, 2026): the Owner can hide one incoming client email from other staff who can open the
 * Inbox (Staff > Roles). Behind the Owner's switch inboxHideOn (Off by default). Nothing is deleted: the email keeps a
 * hidden mark (inbox_emails.hidden_at), the Owner still sees it, and "Show to Staff" removes the mark.
 */
import { eq, isNull, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

const e = schema.inboxEmails;

export async function inboxHideOn(): Promise<boolean> {
  return (await getSettings()).inboxHideOn === true;
}

/** True when this person must not see emails the Owner hid (anyone but the Owner, while the switch is on). */
export async function hidesFor(role: string | null | undefined): Promise<boolean> {
  return role !== "owner" && (await inboxHideOn());
}

/** The extra condition for a list: nothing hidden, or undefined (no condition) when this person sees everything. */
export const hiddenWhere = (hide: boolean): SQL | undefined => (hide ? isNull(e.hiddenAt) : undefined);

/** Hide or show one email; writes the Activity log. Returns false when the email does not exist. */
export async function setHidden(id: number, hidden: boolean, by: { userId: number | null; name: string }): Promise<boolean> {
  const [row] = await db.update(e).set({ hiddenAt: hidden ? new Date() : null }).where(eq(e.id, id)).returning({ id: e.id });
  if (!row) return false;
  await db.insert(schema.auditLog).values({ action: hidden ? "inbox.hidden" : "inbox.shown", entityType: "inbox_email", entityId: String(id), after: { by: by.name }, userId: by.userId });
  return true;
}

/** True when this person may not see or act on this email (the Owner hid it and the switch is on). */
export async function blockedFor(role: string | null | undefined, id: number): Promise<boolean> {
  if (!(await hidesFor(role))) return false;
  const [row] = await db.select({ hiddenAt: e.hiddenAt }).from(e).where(eq(e.id, id));
  return !!row?.hiddenAt;
}
