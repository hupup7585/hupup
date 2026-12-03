import { beforeAll, describe, expect, it, vi } from "vitest";

/* Main proof 3 (Dec 3, 2026): checklist A43, A199, A201-A205, A208, A209, A241-A249. Each behind its own Owner switch;
   Off = today. Availability goes through the same locked engine as every booking (getUsage, checkBookable, lockStock). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { checkBookable } from "@/lib/availability";
import { createOrderWithItems, getOrderWithItems } from "@/lib/orders";
import { flattenAccessoryNeeds, parseAccessoryNeeds } from "@/lib/accessory-needs";
import { nestedPackageContentsRule, parseNestedPackageContents } from "@/lib/package-contents";
import { packageReminders, parsePackageChoices, shareUnitPrices, swapPackageChoice, unpackPackage } from "@/lib/package-options";
import { otherVersions, parseVariations } from "@/lib/item-variations";
import { withHiddenParts, packingTotals } from "@/lib/packing-list";
import { secondNumbersFor } from "@/lib/sms";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const D = SETTING_DEFAULTS as Record<string, unknown>;
const next = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const book = (items: { productId: number; qty: number }[], date: string) => createOrderWithItems({ items, eventDate: date, pickupDate: next(date), channel: "POS", status: "PENDING_PAYMENT" });

let course = 0, partA = 0, partB = 0, house = 0, blower = 0, cord = 0, panel = 0, party = 0, mega = 0, castle = 0, princess = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Obstacle Courses", sortOrder: 1, active: true }).returning();
  const add = async (name: string, priceCents: number, quantity: number) => (await db.insert(schema.products).values({ categoryId: c.id, name, priceCents, quantity, active: true }).returning())[0].id;
  course = await add("Big Course", 60000, 0); // the whole course: a package of its two parts (0 = no own limit)
  partA = await add("Course Part A", 35000, 1);
  partB = await add("Course Part B", 35000, 1);
  house = await add("Proof House", 20000, 5);
  blower = await add("Proof Blower", 1000, 5);
  cord = await add("Proof Cord", 500, 1);
  panel = await add("Birthday Panel", 2500, 1);
  party = await add("Party Pack", 50000, 0);
  mega = await add("Mega Pack", 90000, 0);
  castle = await add("Castle Bounce House", 20000, 1);
  princess = await add("Princess Bounce House", 20000, 1);
  await set("packageContents", JSON.stringify({ [course]: { [partA]: 1, [partB]: 1 }, [party]: { [castle]: 1, [blower]: 1 } }));
});

describe("A201, A202, A204: an obstacle course whose parts rent alone (packagesOn: the course is a package of its parts)", () => {
  it("Off (today): the course and a part are counted on their own; On: booking a part blocks the whole course that day, and the course blocks its parts", async () => {
    const day = "2031-07-07";
    expect((await book([{ productId: partA, qty: 1 }], day)).ok).toBe(true);
    expect(await checkBookable(course, 0, day, db, next(day))).toBe(0); // quantity 0 and no package rule = nothing to book
    await set("packagesOn", true);
    expect(await checkBookable(course, 0, day, db, next(day))).toBe(0); // part A is out: the whole course cannot go
    const day2 = "2031-07-08";
    expect(await checkBookable(course, 0, day2, db, next(day2))).toBe(1);
    expect((await book([{ productId: course, qty: 1 }], day2)).ok).toBe(true);
    expect(await checkBookable(partB, 1, day2, db, next(day2))).toBe(0); // the course holds its parts (A202 how pieces block each other)
    await set("packagesOn", false);
  });
});

describe("A209: nested accessories (nestedAccessoriesOn)", () => {
  it("flattens an accessory's own accessories, loops stopped", () => {
    expect(D.nestedAccessoriesOn).toBe(false);
    const needs = parseAccessoryNeeds({ 1: [{ accessoryProductId: 2, qtyPerUnit: 1 }], 2: [{ accessoryProductId: 3, qtyPerUnit: 2 }], 3: [{ accessoryProductId: 2, qtyPerUnit: 1 }] });
    expect(flattenAccessoryNeeds(needs).get(1)).toEqual([{ accessoryProductId: 2, qtyPerUnit: 1 }, { accessoryProductId: 3, qtyPerUnit: 2 }]);
  });
  it("Off: the cord a blower needs is not counted for a house; On: it is, so a second house that day is refused", async () => {
    await set("accessoryNeeds", JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }], [blower]: [{ accessoryProductId: cord, qtyPerUnit: 1 }] }));
    await set("accessoryStockCheck", true);
    const day = "2031-07-14";
    expect((await book([{ productId: house, qty: 1 }], day)).ok).toBe(true);
    expect(await checkBookable(house, 5, day, db, next(day))).toBe(4); // one level: the only cord is never counted
    await set("nestedAccessoriesOn", true);
    expect(await checkBookable(house, 5, day, db, next(day))).toBe(0); // the one cord went with the first house
    await set("nestedAccessoriesOn", false);
    await set("accessoryStockCheck", false);
  });
});

describe("A203: art panels tracked as their own stock (accessoryStockCheck)", () => {
  it("a house that needs the one Birthday Panel: two such bookings on one day, the second is refused", async () => {
    await set("accessoryNeeds", JSON.stringify({ [princess]: [{ accessoryProductId: panel, qtyPerUnit: 1 }] }));
    await set("accessoryStockCheck", true);
    const day = "2031-07-21";
    expect((await book([{ productId: panel, qty: 1 }], day)).ok).toBe(true); // the panel rented by itself
    expect(await checkBookable(princess, 1, day, db, next(day))).toBe(0);
    await set("accessoryStockCheck", false);
    await set("accessoryNeeds", "");
  });
});

describe("A243: packages inside packages (nestedPackagesOn)", () => {
  it("reads nested packages, flattened; loops stopped; the old one-level check stays for packageContents", () => {
    expect([D.nestedPackagesOn, D.nestedPackageContents]).toEqual([false, ""]);
    expect([...parseNestedPackageContents({ 9: { 8: 2, 3: 1 }, 8: { 1: 1, 2: 3 } }).get(9)!].sort((a, b) => a[0] - b[0])).toEqual([[1, 2], [2, 6], [3, 1]]);
    expect(parseNestedPackageContents({ 1: { 2: 1 }, 2: { 1: 1, 5: 1 } }).get(1)).toEqual(new Map([[5, 1]]));
    expect(nestedPackageContentsRule('{"9": {"8": 1}, "8": {"1": 1}}')).toBeNull();
    expect(nestedPackageContentsRule('{"9": {"9": 1}}')).toMatch(/itself/);
  });
  it("Off: the Mega Pack (Party Pack + course) is not counted by its contents; On: the castle inside the Party Pack inside it counts", async () => {
    await set("packagesOn", true);
    await set("nestedPackageContents", JSON.stringify({ [mega]: { [party]: 1, [partA]: 1 } }));
    const day = "2031-07-28";
    expect((await book([{ productId: castle, qty: 1 }], day)).ok).toBe(true);
    expect(await checkBookable(mega, 0, day, db, next(day))).toBe(0); // not a package while Off (quantity 0)
    await set("nestedPackagesOn", true);
    expect(await checkBookable(mega, 0, day, db, next(day))).toBe(0); // the only castle is out
    expect(await checkBookable(mega, 0, "2031-07-29", db, next("2031-07-29"))).toBe(1);
    await set("nestedPackagesOn", false);
    await set("packagesOn", false);
  });
});

describe("A244, A249: package add-ons and service reminders (packageExtrasOn)", () => {
  it("Off = none; On = the reminders for the booked packages; New Booking adds them to its message", async () => {
    expect([D.packageExtrasOn, D.packageExtras]).toEqual([false, ""]);
    const s = { packageExtras: "Party Pack: offer Ball Pit, Popcorn Machine; remind Setup" };
    expect(packageReminders({ ...s, packageExtrasOn: false }, ["Party Pack"])).toEqual([]);
    expect(packageReminders({ ...s, packageExtrasOn: true }, ["Party Pack", "Slide"])).toEqual(["Party Pack: offer Ball Pit, Popcorn Machine.", "Party Pack: add Setup if the customer wants it."]);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8")).toContain("packageReminders(");
  });
});

describe("A245, A246: a package changed on one order only (packageUnpackOn)", () => {
  it("shares the package's price over its items, to the cent", () => {
    const u = shareUnitPrices([{ productId: 1, qty: 1, weight: 20000 }, { productId: 2, qty: 2, weight: 1000 }], 50000);
    expect(u.get(1)! * 1 + u.get(2)! * 2).toBe(50000);
    expect(parsePackageChoices("Party Pack: Castle Bounce House | Princess Bounce House").map.get("party pack")).toEqual([["castle bounce house", "princess bounce house"]]);
    expect(parsePackageChoices("Party Pack: Castle").problem).toMatch(/two or more/);
  });
  it("Off refused; On: the package becomes its items at the package's price, then a choice is swapped at the same price; the default contents never change", async () => {
    await set("packagesOn", true);
    const day = "2031-08-04";
    const r = await book([{ productId: party, qty: 1 }], day);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await unpackPackage(r.orderId, party, null)).ok).toBe(false);
    await set("packageUnpackOn", true);
    const u = await unpackPackage(r.orderId, party, null);
    expect(u.ok).toBe(true);
    const full = (await getOrderWithItems(r.orderId))!;
    expect(full.items.map((i) => i.productId).sort()).toEqual([castle, blower].sort());
    expect(full.items.reduce((n, i) => n + i.qty * i.unitPriceCents, 0)).toBe(50000);
    await set("packageChoices", "Party Pack: Castle Bounce House | Princess Bounce House");
    expect((await swapPackageChoice(r.orderId, party, castle, house, null)).ok).toBe(false); // not one of its choices
    const sw = await swapPackageChoice(r.orderId, party, castle, princess, null);
    expect(sw).toEqual({ ok: true, message: "Swapped. The price is the same." });
    const after = (await getOrderWithItems(r.orderId))!;
    expect(after.items.map((i) => i.productId).sort()).toEqual([princess, blower].sort());
    expect(after.items.reduce((n, i) => n + i.qty * i.unitPriceCents, 0)).toBe(50000);
    const kept = (await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "packageContents")))[0].value;
    expect((typeof kept === "string" ? JSON.parse(kept) : kept)[party]).toEqual({ [castle]: 1, [blower]: 1 });
    await set("packageUnpackOn", false);
    await set("packagesOn", false);
  });
});

describe("A208, A247: the packing list shows accessories and package contents in the written order (packingListPartsOn)", () => {
  it("Off = the items only; On = staff-only lines for accessories and numbered package contents", async () => {
    expect(D.packingListPartsOn).toBe(false);
    await set("accessoryNeeds", JSON.stringify({ [house]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }));
    const items = [{ orderId: 1, productId: house, qty: 2, name: "Proof House" }, { orderId: 1, productId: party, qty: 1, name: "Party Pack" }];
    expect(await withHiddenParts(items)).toEqual(items);
    await set("packingListPartsOn", true);
    await set("packageContentsOrder", "Party Pack: Castle Bounce House, Proof Blower");
    const out = packingTotals([{ o: { id: 1 }, stop: "delivery" }], await withHiddenParts(items)).out;
    expect(out).toEqual([
      { name: "Party Pack", qty: 1 },
      { name: "Party Pack 1. Castle Bounce House", qty: 1 },
      { name: "Party Pack 2. Proof Blower", qty: 1 },
      { name: "Proof Blower (with Proof House)", qty: 2 },
      { name: "Proof House", qty: 2 },
    ]);
    await set("packingListPartsOn", false);
  });
});

describe("A199: versions of one product (variationsOn)", () => {
  it("Off = none; On = the other versions; New Booking's nearest options read them", async () => {
    expect([D.variationsOn, D.itemVariations]).toEqual([false, ""]);
    expect(parseVariations("Castle: Small").problem).toMatch(/^Line 1/);
    const s = { itemVariations: "Castle Bounce House: Small = #12, Large = #13, Huge = #14" };
    expect(otherVersions({ ...s, variationsOn: false }, 12)).toEqual([]);
    expect(otherVersions({ ...s, variationsOn: true }, 12)).toEqual([{ label: "Large", productId: 13 }, { label: "Huge", productId: 14 }]);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/pos-alternatives.ts", "utf8")).toContain("otherVersions(");
  });
});

describe("A43: texts to a customer's other phones (textSecondNumberOn)", () => {
  it("Off by default; the other numbers are the saved, not removed phones, never the main one; only order texts are copied", async () => {
    expect(D.textSecondNumberOn).toBe(false);
    const [cu] = await db.insert(schema.customers).values({ name: "Two Phones", phone: "+18455550101" }).returning();
    await db.insert(schema.customerContacts).values([
      { customerId: cu.id, kind: "phone", value: "+18455550102" },
      { customerId: cu.id, kind: "phone", value: "+18455550101" },
      { customerId: cu.id, kind: "phone", value: "+18455550103", removedAt: new Date() },
      { customerId: cu.id, kind: "email", value: "x@example.com" },
    ]);
    expect(await secondNumbersFor(cu.id, "+18455550101")).toEqual(["+18455550102"]);
    expect(await secondNumbersFor(null, "+18455550101")).toEqual([]);
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/sms.ts", "utf8");
    expect(src).toMatch(/st\.textSecondNumberOn !== true \|\| st\.customerContactsOn !== true\) return r;/);
    expect(src).toMatch(/\(input\.kind \?\? "transactional"\) !== "transactional"/);
    expect(src).toContain("sendOneMessage({ ...input, to: n, secondCopy: true })");
  });
});
