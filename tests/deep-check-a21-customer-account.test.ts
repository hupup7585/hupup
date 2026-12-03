import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-21 (Abraham, Dec 2, 2026, 8:40 PM ET): customer account page. Off by default (and its words a draft);
   sign-in by a texted code; the customer sees only their own bookings. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { accountData, accountOn, accountToken, codeWords, readAccountToken, requestCode, updateAddress, verifyCode } from "@/lib/customer-account";

const on = { customerAccountOn: true, customerAccountWordsApproved: true, customerAccountCodeWords: "Your Hup Up Attractions code is {code}." };
let me = 0, other = 0, mine = 0, theirs = 0;
beforeAll(async () => {
  me = (await db.insert(schema.customers).values({ name: "Me", phone: "+18455555001", address: "1 Old St, Monroe" }).returning())[0].id;
  other = (await db.insert(schema.customers).values({ name: "Other", phone: "+18455555002" }).returning())[0].id;
  mine = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: me, eventDate: "2027-04-01", pickupDate: "2027-04-02", totalCents: 20000, paidCents: 5000 }).returning())[0].id;
  theirs = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: other, eventDate: "2027-04-01", pickupDate: "2027-04-02", totalCents: 1, paidCents: 0 }).returning())[0].id;
});

describe("A-21: customer account page", () => {
  it("default off: the page does not exist and no code words", () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect(accountOn(D)).toBe(false);
    expect(accountOn({ ...D, customerAccountOn: true })).toBe(false); // words not approved
    expect(codeWords(D, "123456")).toBeNull();
    expect(readFileSync("src/app/account/page.tsx", "utf8")).toContain("if (!acct.accountOn(st)) notFound();");
  });
  it("code sign-in: texted to a customer's phone; wrong codes fail; the right one signs in", async () => {
    const texts: { to: string; body: string }[] = [];
    const send = async (to: string, body: string) => (texts.push({ to, body }), true);
    expect((await requestCode("(845) 555-5001", on, send)).ok).toBe(true);
    expect(texts).toHaveLength(1);
    const code = /(\d{6})/.exec(texts[0].body)![1];
    expect(texts[0].body).toBe(`Your Hup Up Attractions code is ${code}.`);
    expect(await verifyCode("8455555001", code === "000000" ? "111111" : "000000")).toBeNull();
    expect(await verifyCode("8455555001", code)).toBe(me);
    // a phone that is not a customer: the same answer, nothing texted
    expect((await requestCode("8455559999", on, send)).ok).toBe(true);
    expect(texts).toHaveLength(1);
  });
  it("too many codes in an hour are refused", async () => {
    const send = async () => true;
    await requestCode("8455555001", on, send);
    await requestCode("8455555001", on, send);
    expect((await requestCode("8455555001", on, send)).message).toBe("wait");
  });
  it("the signed cookie: own id only, expires, cannot be changed", () => {
    const t = accountToken(me);
    expect(readAccountToken(t)).toBe(me);
    expect(readAccountToken(t.replace(/^\d+/, String(other)))).toBeNull();
    expect(readAccountToken(accountToken(me, Date.now() - 2 * 86_400_000))).toBeNull();
  });
  it("sees only their own orders, with the balance and pay link; can update the address", async () => {
    process.env.AUTH_SECRET ||= "test-secret";
    const d = (await accountData(me))!;
    expect(d.orders.map((o) => o.id)).toEqual([mine]);
    expect(d.orders.some((o) => o.id === theirs)).toBe(false);
    expect(d.orders[0].dueCents).toBe(15000);
    expect(d.orders[0].payLink).toContain(`/pay/${1000 + mine}?t=`);
    expect(await updateAddress(me, "x")).toBe(false);
    expect(await updateAddress(me, "2 New Rd, Monroe NY")).toBe(true);
    expect((await accountData(me))!.customer.address).toBe("2 New Rd, Monroe NY");
  });
});
