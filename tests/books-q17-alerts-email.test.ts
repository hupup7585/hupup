import { describe, expect, it, vi } from "vitest";

/* Q17 (built behind a Books Options choice; today stays): the Owner's Books alerts by email once a day. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const mail = { sent: [] as { to: string; subject: string; body: string }[] };
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, body: string) => (mail.sent.push({ to, subject, body }), { sent: true }),
}));
process.env.ADMIN_EMAIL = "owner@example.com";

import { readFileSync } from "node:fs";
import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { sendAlertsEmail } from "@/lib/books-alerts-email";

const at = (d: string) => new Date(`${d}T15:00:00Z`); // 10 AM New York

describe("Q17: the Owner's alerts by email", () => {
  it("empty (today): nothing is sent", async () => {
    await saveSetting("booksAlertsOver", "1000");
    await addEntry({ entryDate: "2026-12-02", kind: "expense", category: "Equipment", party: "Tent Co", amountCents: 250000, method: "cash" } as never, null);
    expect(await sendAlertsEmail(at("2026-12-03"))).toMatchObject({ off: true });
    expect(mail.sent).toHaveLength(0);
  });

  it("daily: the new alerts once a day; not again the same day; not on Shabbos; nothing when nothing is new", async () => {
    await saveSetting("booksAlertsEmail", "daily");
    expect(await sendAlertsEmail(at("2026-12-03"))).toEqual({ sent: 1 });
    expect(mail.sent[0]).toMatchObject({ to: "owner@example.com", subject: "Hup Up Attractions: 1 Books alert" });
    expect(mail.sent[0].body).toContain("Large expense: Tent Co (2500.00)");
    expect(await sendAlertsEmail(at("2026-12-03"))).toEqual({ sent: 0 });
    expect(await sendAlertsEmail(new Date("2026-12-04T23:30:00Z"))).toMatchObject({ held: true }); // Friday 6:30 PM, after candle lighting
    expect(await sendAlertsEmail(at("2026-12-05"))).toMatchObject({ held: true }); // Shabbos
    expect(await sendAlertsEmail(at("2026-12-06"))).toEqual({ sent: 0 }); // nothing new since
    expect(mail.sent).toHaveLength(1);
  });

  it("is in the daily job and the Jobs list", () => {
    expect(readFileSync("src/app/api/cron/release-holds/route.ts", "utf8")).toContain('runJob("Books alerts email"');
    expect(readFileSync("src/lib/job-settings.ts", "utf8")).toContain('name: "Books alerts email"');
  });
});
