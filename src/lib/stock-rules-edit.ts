import { accessoryNeedsRule, parseAccessoryNeeds } from "@/lib/accessory-needs";
import { packageContentsRule, parsePackageContents } from "@/lib/package-contents";
import { MAX_BUFFER_DAYS, parseRentalBufferDays, rentalBufferDaysRule } from "@/lib/rental-buffer-days";

/**
 * Main's follow-up to WF-16 / CR-7 (Dec 3, 2026): the Owner edits the accessories each item needs and the cleaning
 * days after pickup on Catalog > Stock Rules, one item at a time, instead of typing the coded text on All Settings.
 * These only build the same saved text (the same checks as All Settings); nothing else changes.
 */
export class StockRuleError extends Error {}

const whole = (raw: unknown, min: number, max: number, what: string) => {
  const t = String(raw ?? "").trim();
  if (!/^\d{1,3}$/.test(t) || Number(t) < min || Number(t) > max) throw new StockRuleError(`${what}: a whole number from ${min} to ${max}.`);
  return Number(t);
};

/** The accessoryNeeds text with one item's accessory set (perUnit 0 = taken off). */
export function withAccessory(saved: unknown, itemId: number, accessoryId: number, perUnitRaw: unknown): string {
  if (itemId === accessoryId) throw new StockRuleError("An item cannot be its own accessory.");
  const per = whole(perUnitRaw, 0, 99, "How many for each unit");
  const needs = parseAccessoryNeeds(saved);
  const list = (needs.get(itemId) ?? []).filter((n) => n.accessoryProductId !== accessoryId);
  if (per > 0) list.push({ accessoryProductId: accessoryId, qtyPerUnit: per });
  if (list.length) needs.set(itemId, list);
  else needs.delete(itemId);
  const obj = Object.fromEntries([...needs].sort(([a], [b]) => a - b).map(([k, v]) => [String(k), v]));
  const text = Object.keys(obj).length ? JSON.stringify(obj) : "";
  const bad = accessoryNeedsRule(text);
  if (bad) throw new StockRuleError(bad);
  return text;
}

/** The rentalBufferDays text with one item's ("12") or category's ("c:3") days set (empty = its own entry taken off). */
export function withBufferDays(saved: unknown, key: string, daysRaw: unknown): string {
  if (!/^(c:)?\d{1,9}$/.test(key)) throw new StockRuleError("That item or category is not on the list.");
  const b = parseRentalBufferDays(saved);
  const map = new Map<string, number>([...[...b.products].map(([k, v]) => [String(k), v] as const), ...[...b.categories].map(([k, v]) => [`c:${k}`, v] as const)]);
  // Main proof 4 (A256 / A258): the "*" and "b:" entries written in All Settings are kept as they are
  if (b.all !== undefined) map.set("*", b.all);
  for (const [k, v] of b.before.products) map.set(`b:${k}`, v);
  for (const [k, v] of b.before.categories) map.set(`b:c:${k}`, v);
  if (b.before.all !== undefined) map.set("b:*", b.before.all);
  if (String(daysRaw ?? "").trim() === "") map.delete(key);
  else map.set(key, whole(daysRaw, 0, MAX_BUFFER_DAYS, "Cleaning days after pickup"));
  const text = map.size ? JSON.stringify(Object.fromEntries(map)) : "";
  const bad = rentalBufferDaysRule(text);
  if (bad) throw new StockRuleError(bad);
  return text;
}

/** Main's follow-up to CR-2 (Dec 3, 2026): the packageContents text with one item set in one package (units 0 = taken off). */
export function withPackageItem(saved: unknown, packageId: number, itemId: number, unitsRaw: unknown): string {
  if (packageId === itemId) throw new StockRuleError("A package cannot contain itself.");
  const units = whole(unitsRaw, 0, 99, "How many in each package");
  const pk = parsePackageContents(saved);
  if (units > 0 && pk.has(itemId)) throw new StockRuleError("A package cannot contain another package.");
  const list = new Map(pk.get(packageId) ?? []);
  if (units > 0) list.set(itemId, units);
  else list.delete(itemId);
  if (list.size) pk.set(packageId, list);
  else pk.delete(packageId);
  const obj = Object.fromEntries([...pk].sort(([a], [b]) => a - b).map(([k, v]) => [String(k), Object.fromEntries([...v].sort(([a], [b]) => a - b).map(([i, n]) => [String(i), n]))]));
  const text = Object.keys(obj).length ? JSON.stringify(obj) : "";
  const bad = packageContentsRule(text);
  if (bad) throw new StockRuleError(bad);
  return text;
}
