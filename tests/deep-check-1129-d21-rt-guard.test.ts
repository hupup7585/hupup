import { describe, expect, it, vi, beforeAll } from "vitest";

/* Deep check Nov 29 08:58 D21: the pay link never opens before Rabbeinu Tam (Abraham, Nov 28, 2026, 11:05 PM "only from
   the shkiah till the rabbanu tam"), also when Admin's reopen time is set to tzeis. Before the fix the link opened at
   tzeis, 20+ minutes before Rabbeinu Tam. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { calendarDefaults, sunsetOn } from "@/lib/jewish-calendar";
import { paymentsClosed } from "@/lib/payments-closed";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

describe("D21: Rabbeinu Tam guard on the pay link", () => {
  const rt = new Date(sunsetOn("2026-12-12", calendarDefaults()).getTime() + 72 * 60_000);
  it("reopen set to tzeis: closed 20 minutes before Rabbeinu Tam, the words show Rabbeinu Tam; open at Rabbeinu Tam", async () => {
    await saveSetting("reopenAfter" as never, "tzeis" as never);
    const before = await paymentsClosed(new Date(rt.getTime() - 20 * 60_000));
    expect(before?.reason).toBe("Shabbes");
    expect(before?.reopens?.getTime()).toBe(rt.getTime());
    expect(await paymentsClosed(new Date(rt.getTime() + 60_000))).toBeNull();
  });
  it("default (Rabbeinu Tam): unchanged, open again from Rabbeinu Tam", async () => {
    await saveSetting("reopenAfter" as never, calendarDefaults().reopenAfter as never);
    expect((await paymentsClosed(new Date(rt.getTime() - 60_000)))?.reopens?.getTime()).toBe(rt.getTime());
    expect(await paymentsClosed(new Date(rt.getTime() + 60_000))).toBeNull();
  });
});
