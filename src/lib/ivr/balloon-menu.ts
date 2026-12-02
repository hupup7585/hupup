/**
 * Box 153, the jumping balloons menu (Abraham, Nov 19, 2026, approved word for word). Each key is one balloon, found in
 * Admin by its name; the item number is read digit by digit ("seven two zero one"). No second page, no "more" key.
 * Keys 10, 11 and 12: after 1 the line waits 2 seconds for a second digit (pound skips the wait; never announced).
 */
export const BALLOON_MENU = [
  { key: "1", name: "Soft Hop", number: "7201" },
  { key: "2", name: "Sunlight Spot", number: "7202" },
  { key: "3", name: "Blue Bounce", number: "7203" },
  { key: "4", name: "Ball Buster", number: "7204" },
  { key: "5", name: "Rising Joy", number: "7205" },
  { key: "6", name: "Family Fun", number: "7206" },
  { key: "7", name: "Adventure Zone", number: "7207" },
  { key: "8", name: "Wide Slide", number: "7208" },
  { key: "9", name: "Amusing Obstacle", number: "7209" },
  { key: "10", name: "Mega Mountain", number: "7210" },
  { key: "11", name: "Wheel Thrill", number: "7211" }, // Abraham, Nov 22, 2026: Wheel Thrill is item 11
  { key: "12", name: "Bounce Blast", number: "7212" },
] as const;

/** Seconds the line waits for a second digit after 1. */
export const BALLOON_SECOND_DIGIT_SECONDS = 2;

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** "7201" -> "seven two zero one" */
export const digitWords = (n: string) => n.replace(/\D/g, "").split("").map((d) => WORDS[Number(d)]).join(" ");

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export type BalloonMenuEntry = { key: string; name: string; number: string };

/** The menu entry for a balloon (by its Admin name), if it is on box 153 (in `menu`: the Owner's order, see balloonMenu). */
export const balloonEntry = (name: string, menu: readonly BalloonMenuEntry[] = BALLOON_MENU) => menu.find((b) => norm(b.name) === norm(name)) ?? null;

/**
 * New plan 9C item 22 (Abraham, Dec 2, 2026): the order of the 12 recorded balloons on the phone and which are read,
 * set on Phone settings (setting phoneBalloonList, JSON {order: item numbers, off: item numbers}). Blank = today's
 * list. Each balloon keeps its own name and item number recordings; the key follows its place in the order, said by
 * the recorded "press 1." to "press 12." lines. A balloon that is off is not read and its key does nothing (the keys
 * after it stay, the way a balloon switched off in Catalog works today).
 */
export type BalloonList = { order: string[]; off: string[] };
const NUMBERS: string[] = BALLOON_MENU.map((b) => b.number);
export function parseBalloonList(text: unknown): BalloonList {
  let raw: unknown;
  try {
    raw = JSON.parse(String(text ?? "").trim() || "{}");
  } catch {
    raw = {};
  }
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // Hotline item 47: an Admin-added balloon is "p" and its Catalog id (p31); the 12 recorded ones are their item numbers
  const nums = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String).filter((n) => NUMBERS.includes(n) || /^p\d+$/.test(n)))] : []);
  return { order: nums(r.order), off: nums(r.off) };
}
/** The balloons that are read on the phone, each with its key, in the Owner's order (default: box 153 as recorded). */
export function balloonMenu(settings: Record<string, unknown> | undefined): BalloonMenuEntry[] {
  const list = parseBalloonList(settings?.phoneBalloonList);
  list.order = list.order.filter((n) => NUMBERS.includes(n)); // the 12 recorded ones only (see balloonSlots for all)
  const order = [...list.order, ...NUMBERS.filter((n) => !list.order.includes(n))];
  return order
    .map((n, i) => ({ ...BALLOON_MENU.find((b) => b.number === n)!, key: String(i + 1) }))
    .filter((b) => !list.off.includes(b.number));
}

/**
 * Hotline A item 47 (Dec 1, 2026): balloons added in Admin that are not one of the 12 recorded ones, in the Admin list
 * order, take keys 13, 14 and on (the recorded keys 1 to 12 never move). Their line waits for Abraham's words (slot
 * balloon_extra): until then they are read on preview only.
 */
export function extraBalloons<T extends { name: string }>(products: T[]): { key: string; product: T }[] {
  return products.filter((p) => !balloonEntry(p.name)).map((product, i) => ({ key: String(BALLOON_MENU.length + 1 + i), product }));
}

/** The product for a key, among the category's products (matched by name). Keys past 12: the Admin-added balloons,
 *  only when `extras` is on (item 47). */
export function balloonForKey<T extends { name: string }>(key: string, products: T[], extras = false, menu: readonly BalloonMenuEntry[] = BALLOON_MENU): T | null {
  const entry = menu.find((b) => b.key === key);
  if (entry) return products.find((p) => norm(p.name) === norm(entry.name)) ?? null;
  return extras ? (extraBalloons(products).find((x) => x.key === key)?.product ?? null) : null;
}

/**
 * Box 155 sizes from the item's Admin "Dimensions" field: the first three numbers are length, width and height in feet
 * ("15 by 20 by 12 feet", "15' x 20' x 12'"). Null when the field does not have all three.
 */
export function balloonSizes(dimensions: string): { length: string; width: string; height: string } | null {
  const n = (dimensions ?? "").match(/\d+(?:\.\d+)?/g);
  return n && n.length >= 3 ? { length: n[0], width: n[1], height: n[2] } : null;
}

/**
 * How the key is said after "press," (live). Keys 10 to 12 for now as "one zero", "one one", "one two", the way box 153
 * read them; Abraham will say how they are spoken (Nov 19, 2026).
 */
export const balloonKeyWords = (key: string) => (key.length > 1 ? digitWords(key) : key);

/**
 * Hotline item 47 (Abraham, Dec 2, 2026): the balloon list on the phone comes from Admin: every active balloon in the
 * jumping balloons category of Catalog (added, removed or switched off there), in the order and on/off set on Phone
 * settings (phoneBalloonList). Default: today's list exactly: the 12 recorded balloons as recorded (Soft Hop key 1 to
 * Bounce Blast key 12), then balloons added in Catalog in Catalog order (keys 13 and on). The key is the place in the
 * order; a balloon that is off or no longer in Catalog keeps its place (the keys after it do not move) and is not read.
 * A recorded balloon at keys 1 to 12 plays its recorded name, item number and "press N."; any other is said by the
 * hotline voice in the same words ("For the {name}, press {key}.", line balloon_extra).
 */
export type BalloonSlot = { key: string; id: string; name: string; number: string | null; productId: number | null; off: boolean };
export const balloonId = (p: { id: number; name: string }) => balloonEntry(p.name)?.number ?? `p${p.id}`;
export function balloonSlots(settings: Record<string, unknown> | undefined, products: readonly { id: number; name: string }[]): BalloonSlot[] {
  const list = parseBalloonList(settings?.phoneBalloonList);
  const extras = products.filter((p) => !balloonEntry(p.name));
  const all = [...NUMBERS, ...extras.map((p) => `p${p.id}`)];
  const order = [...list.order.filter((id) => all.includes(id)), ...all.filter((id) => !list.order.includes(id))];
  return order.map((id, i) => {
    const rec = BALLOON_MENU.find((b) => b.number === id);
    const prod = rec ? products.find((p) => norm(p.name) === norm(rec.name)) : products.find((p) => `p${p.id}` === id);
    return { key: String(i + 1), id, name: rec?.name ?? prod?.name ?? id, number: rec?.number ?? null, productId: prod?.id ?? null, off: list.off.includes(id) || !prod };
  });
}
/** The balloon for a key: on, in Catalog, and among `available` (the list as read, e.g. free that date). */
export function slotForKey<T extends { id: number }>(key: string, slots: readonly BalloonSlot[], available: readonly T[]): T | null {
  const slot = slots.find((x) => x.key === key && !x.off);
  return (slot && available.find((p) => p.id === slot.productId)) ?? null;
}
/** True when the slot plays its three recordings (one of the 12 recorded, at keys 1 to 12). */
export const slotRecorded = (x: BalloonSlot) => x.number !== null && Number(x.key) <= BALLOON_MENU.length;
