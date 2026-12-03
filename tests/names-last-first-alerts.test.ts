import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham, Tue Dec 1, 2026, 4:47-4:51 PM ET: the voicemail alert and the staff texts and announcements say the caller's
   name last name first, like every other screen: "Gluck, Mordche". */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }),
  sendSms: async () => ({ sent: true }),
}));

import { db, schema } from "@/lib/db";
import { nameFirstFirst, nameLastFirst } from "@/lib/name-last-first";
import { voicemailAlert, mainBox } from "@/lib/voicemail";
import { callerName } from "@/lib/vm-boxes";
import { alertMissedCall } from "@/lib/owner-alerts";
import { saveSetting } from "@/lib/settings";

const PHONE = "+18455550161";
const DIR_PHONE = "+18455550162";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.customers).values({ phone: PHONE, name: "Mordche Gluck" });
  await db.insert(schema.directoryEntries).values({ lastName: "Gluck", firstName: "Mordche", house: "4", street: "Garfield Road", town: "Kiryas Joel", zip: "10950", phone: DIR_PHONE });
  const box = await mainBox();
  await db.update(schema.voicemailBoxes).set({ notifyEmail: ["owner@example.test"] }).where((await import("drizzle-orm")).eq(schema.voicemailBoxes.id, box.id));
  await saveSetting("missedCallAlerts", true as never);
});

describe("caller names last name first", () => {
  it("the rule: 'Mordche Gluck' -> 'Gluck, Mordche'; already last name first, or one word, unchanged", () => {
    expect(nameLastFirst("Mordche Gluck")).toBe("Gluck, Mordche");
    expect(nameLastFirst("  Mordche  Yosef Gluck ")).toBe("Gluck, Mordche Yosef");
    expect(nameLastFirst("Gluck, Mordche")).toBe("Gluck, Mordche");
    expect(nameLastFirst("Gluck")).toBe("Gluck");
    expect(nameLastFirst("Mrs. Klein")).toBe("Mrs. Klein");
    expect(nameLastFirst(null)).toBe("");
  });
  it("the voicemail alert to Abraham: 'Caller: Gluck, Mordche (845) 555-0161'", () => {
    const a = voicemailAlert({ fromNumber: PHONE, durationSec: 12, transcription: null, urgent: false, createdAt: new Date("2026-12-01T21:00:00Z") }, { callerName: "Mordche Gluck", box: "Main", playLink: "https://x", attached: true });
    expect(a.email).toContain("Caller: Gluck, Mordche (845) 555-0161");
    expect(a.email).not.toContain("Mordche Gluck");
  });
  it("the name read out to staff in voicemail: last name first, for a customer and for a directory household", async () => {
    expect(await callerName(PHONE)).toBe("Gluck, Mordche");
    expect(await callerName(DIR_PHONE)).toBe("Gluck, Mordche");
  });
  it("the missed-call alert (reached voicemail and hung up): 'Gluck, Mordche'", async () => {
    h.emails.length = 0;
    await alertMissedCall({ callSid: "CAnames", from: PHONE, at: new Date("2026-12-01T21:00:00Z"), how: "voicemail_no_message", data: null });
    expect(h.emails.length).toBeGreaterThan(0);
    expect(h.emails[0].subject).toContain("Missed call from Gluck, Mordche (845) 555-0161");
    expect(h.emails[0].body).toContain("Caller: Gluck, Mordche (845) 555-0161");
  });
  it("decided item A47's alternative: first name first, an Owner switch (Off by default); the same places change", async () => {
    expect(nameFirstFirst("Gluck, Mordche")).toBe("Mordche Gluck");
    expect(nameFirstFirst("Mrs. Klein")).toBe("Mrs. Klein");
    const a = voicemailAlert({ fromNumber: PHONE, durationSec: 12, transcription: null, urgent: false, createdAt: new Date("2026-12-01T21:00:00Z") }, { callerName: "Gluck, Mordche", box: "Main", playLink: "https://x", attached: true, firstFirst: true });
    expect(a.email).toContain("Caller: Mordche Gluck (845) 555-0161");
    await saveSetting("alertNamesFirstFirst", true);
    try {
      expect(await callerName(PHONE)).toBe("Mordche Gluck");
      expect(await callerName(DIR_PHONE)).toBe("Mordche Gluck");
      h.emails.length = 0;
      await alertMissedCall({ callSid: "CAnames2", from: PHONE, at: new Date("2026-12-01T21:05:00Z"), how: "voicemail_no_message", data: null });
      expect(h.emails[0].subject).toContain("Missed call from Mordche Gluck (845) 555-0161");
    } finally {
      await saveSetting("alertNamesFirstFirst", false);
    }
    expect(await callerName(PHONE)).toBe("Gluck, Mordche");
  });
});
