import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { leadPagesOn, pagesNote, pagesSeen } from "@/lib/lead-pages";

/** Coverage A493: adds "Pages seen before asking: N" to a new inquiry's staff notes (switch on; never throws). */
export async function saveLeadPages(inquiryId: number, raw: unknown): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    if (!leadPagesOn((await getSettings()) as unknown as Record<string, unknown>)) return false;
    const n = pagesSeen(raw);
    if (n === null) return false;
    const [q] = await db.select({ notes: schema.websiteInquiries.staffNotes }).from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, inquiryId)).limit(1);
    if (!q) return false;
    await db.update(schema.websiteInquiries).set({ staffNotes: q.notes ? `${q.notes}\n${pagesNote(n)}` : pagesNote(n) }).where(eq(schema.websiteInquiries.id, inquiryId));
    return true;
  } catch {
    return false;
  }
}
