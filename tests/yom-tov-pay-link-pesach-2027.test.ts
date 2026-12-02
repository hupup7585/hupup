import { afterAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:35 and 12:36 AM ET (final): the payment link (/pay) closes for Yom Tov the same way as for
 * Shabbes, from the cut-off before shkiah on Erev Yom Tov until zman Rabbeinu Tam at the end of Yom Tov (Monroe NY), and
 * stays closed through Yom Tov and Shabbes back to back. Pesach 2027: Erev Pesach Wed Apr 21; Yom Tov Thu-Fri Apr 22-23,
 * then Shabbes Apr 24; the last days Yom Tov Wed-Thu Apr 28-29. The Yom Tov words still wait for Abraham (today's
 * placeholder shows); the reopen on the next working day after back-to-back days is the Admin session's board 23.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { paymentsClosed } from "@/lib/payments-closed";
import { bookingLock, sunsetOn } from "@/lib/jewish-calendar";
import { SETTING_DEFAULTS } from "@/lib/settings";

const s = SETTING_DEFAULTS as never;
const ny = (local: string) => new Date(`${local}-04:00`); // daylight time
const at = async (d: Date) => {
  process.env.HUP_CALENDAR_NOW = d.toISOString();
  return paymentsClosed(d);
};
afterAll(() => {
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("payment link on Yom Tov (Pesach 2027)", () => {
  it("Erev Pesach: open at noon; closed at shkiah and 1 minute after, for Yom Tov", async () => {
    expect(await at(ny("2027-04-21T12:00:00"))).toBeNull();
    const shkiah = sunsetOn("2027-04-21", s);
    for (const d of [shkiah, new Date(shkiah.getTime() + 60_000)]) {
      const c = await at(d);
      expect(c, d.toISOString()).not.toBeNull();
      expect(c!.reason).toBe("Yom Tov");
    }
  });

  it("closed through Yom Tov into Shabbes: Thursday and Friday (Yom Tov), Saturday afternoon (Shabbes)", async () => {
    for (const d of ["2027-04-22T12:00:00", "2027-04-23T12:00:00", "2027-04-23T21:00:00", "2027-04-24T15:00:00"]) expect(await at(ny(d)), d).not.toBeNull();
  });

  it("last day of Pesach: closed 1 minute before zman Rabbeinu Tam, open 1 minute after", async () => {
    // Q21 (Abraham, Dec 1, 2026, 11:01 PM ET): the link opens right at Rabbeinu Tam (the phone opens 2 minutes later)
    const end = new Date(bookingLock(ny("2027-04-29T20:00:00"), s).opensAt!.getTime() - 2 * 60_000); // the end of Yom Tov (Rabbeinu Tam)
    expect(end.getTime()).toBeGreaterThan(sunsetOn("2027-04-29", s).getTime() + 71 * 60_000);
    expect(await at(new Date(end.getTime() - 60_000))).not.toBeNull();
    expect(await at(new Date(end.getTime() + 60_000))).toBeNull();
  });

  it("Yom Tov keeps today's notice (his Yom Tov words are not approved yet); Shabbes keeps his approved words", async () => {
    const yt = await at(ny("2027-04-22T12:00:00"));
    expect(yt!.lines).toEqual(["Payments are closed at this time."]);
  });
});

describe("the blessing under the closed notice, and written Shabbos (Abraham, Nov 30, 2026, 12:39 and 12:42 AM ET)", () => {
  it("Shabbos: the notice without its last line, and the heading 'A Good Shabbos!'; Yom Tov: 'A Good Yom Tov!'", async () => {
    const { closedNoticeParts } = await import("@/lib/payments-closed");
    expect(closedNoticeParts({ reason: "Shabbes", lines: ["Our payments are closed for Shabbos, ...", "A good Shabbos!"] })).toEqual({ lines: ["Our payments are closed for Shabbos, ..."], blessing: "A Good Shabbos!" });
    expect(closedNoticeParts({ reason: "Yom Tov", lines: ["Payments are closed at this time."] })).toEqual({ lines: ["Payments are closed at this time."], blessing: "A Good Yom Tov!" });
    const yt = await at(ny("2027-04-22T12:00:00"));
    expect(closedNoticeParts(yt!).blessing).toBe("A Good Yom Tov!");
  });
  it("the pay page shows the blessing as a centered bold heading under the notice", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
    expect(src).toMatch(/className="mt-6 text-center text-2xl font-extrabold[^"]*" data-closed-blessing>\{closedNoticeParts\(closed\)\.blessing\}/);
  });
  it("written words say Shabbos; Admin words typed with Shabbes are shown as Shabbos; the phone's spoken words keep Shabbes", async () => {
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    const { PAY_SHABBES_DEFAULT } = await import("@/lib/payments-closed");
    expect(PAY_SHABBES_DEFAULT).not.toMatch(/Shabbes/);
    expect(PAY_SHABBES_DEFAULT).toContain("Our payments are closed for Shabbos, this link will open again right after Shabbos");
    expect(writtenShabbos("Saturday (Shabbes): Closed. Mutze Shabbes.")).toBe("Saturday (Shabbos): Closed. Mutze Shabbos.");
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(Object.values(PROMPTS).some((p) => /Shabbes/.test((p as { text: string }).text))).toBe(true); // spoken lines unchanged
  });
});
