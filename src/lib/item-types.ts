/**
 * Item types (Admin handoff Phase 4, Nov 27, 2026). Until now the system worked out what an item is from words in its
 * name ("laser", "maze", "paddle", "ocean", "6", "four" ...), in 26 places. The Owner can now set it explicitly on
 * Catalog > Item types; the choice is kept in the setting "itemTypes" (no database change). Anything not set is still
 * worked out from the name exactly as before, so nothing changes until the Owner sets a type.
 */

export const CATEGORY_KINDS = ["laser_tag", "laser_addons", "paddle_boat", "ocean_balls", "jumping_balloon", "other"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];
export const CATEGORY_KIND_LABEL: Record<CategoryKind, string> = {
  laser_tag: "Laser tag (mazes and gun sets)",
  laser_addons: "Laser tag add-on packs (only with a maze)",
  paddle_boat: "Paddle boats",
  ocean_balls: "Ocean balls (offered with a jumping balloon)",
  jumping_balloon: "Jumping balloons and other inflatables",
  other: "Other",
};

export const LASER_ROLES = ["maze_six", "maze_four", "maze", "six_guns", "four_guns", "none"] as const;
export type LaserRole = (typeof LASER_ROLES)[number];
export const LASER_ROLE_LABEL: Record<LaserRole, string> = {
  maze_six: "Maze with 6 laser guns",
  maze_four: "Maze with 4 laser guns",
  maze: "Maze (no guns counted)",
  six_guns: "6 laser guns (no maze)",
  four_guns: "4 laser guns (no maze)",
  none: "Not a laser tag set",
};

/**
 * Item 40 (new plan, Abraham, Dec 2, 2026): the Item types list. Each type has a name, what it works like (one of the
 * built-in kinds above, so the phone, New booking, stock and prices treat it that way), its spoken names (one and
 * many), its Box 56 clip, the types offered with it as add-ons, whether offers cover it, and On/Off. A type that works
 * in a new way shows "Needs Claude to connect" and works like Other until it is connected.
 */
export const BOX56_CLIPS = ["jumping_balloon", "laser_tag_set", "paddle_boat", "paddle_boat_package"] as const;
export type Box56Clip = (typeof BOX56_CLIPS)[number];
export type TypeDef = {
  id: string;
  name: string;
  worksLike: CategoryKind | "new";
  spokenOne: string;
  spokenMany: string;
  clip: Box56Clip | "";
  addOns: string[];
  /** Item 41 (Dec 2, 2026): add-ons that must go with it (the rest of addOns are optional) */
  required?: string[];
  offers: boolean;
  on: boolean;
};

/** The built-in types, as the system works today (the defaults: nothing changes until the Owner changes them). */
export const BUILTIN_TYPES: TypeDef[] = [
  { id: "jumping_balloon", name: "Jumping balloons", worksLike: "jumping_balloon", spokenOne: "jumping balloon", spokenMany: "jumping balloons", clip: "jumping_balloon", addOns: ["ocean_balls"], offers: true, on: true },
  { id: "laser_tag", name: "Laser tag", worksLike: "laser_tag", spokenOne: "laser tag set", spokenMany: "laser tag sets", clip: "laser_tag_set", addOns: ["laser_addons"], offers: true, on: true },
  { id: "laser_addons", name: "Laser tag add-on packs", worksLike: "laser_addons", spokenOne: "laser tag add-on pack", spokenMany: "laser tag add-on packs", clip: "laser_tag_set", addOns: [], offers: true, on: true },
  { id: "paddle_boat", name: "Paddle boats", worksLike: "paddle_boat", spokenOne: "paddle boat", spokenMany: "paddle boats", clip: "paddle_boat", addOns: [], offers: true, on: true },
  { id: "ocean_balls", name: "Ocean balls", worksLike: "ocean_balls", spokenOne: "ocean balls", spokenMany: "ocean balls", clip: "jumping_balloon", addOns: [], offers: false, on: true },
  { id: "other", name: "Other", worksLike: "other", spokenOne: "", spokenMany: "", clip: "jumping_balloon", addOns: [], offers: false, on: true },
];
export const isBuiltinType = (id: string) => (CATEGORY_KINDS as readonly string[]).includes(id);
export const needsConnect = (t: TypeDef) => t.worksLike === "new";

/**
 * `categories` keeps the kind each category works like (what the phone, stock and prices read, unchanged); the type a
 * category picked from the list is in `categoryType`; the list itself (built-in types changed, and new types, in the
 * Owner's order) is in `defs`.
 */
export type ItemTypes = { categories: Record<string, CategoryKind>; products: Record<string, LaserRole>; categoryType?: Record<string, string>; defs?: TypeDef[] };

const clean = (v: unknown, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
function cleanDef(d: Partial<TypeDef>): TypeDef | null {
  const id = clean(d.id, 40);
  if (!/^[a-z0-9_-]{1,40}$/.test(id)) return null;
  const base = BUILTIN_TYPES.find((b) => b.id === id);
  const worksLike = base ? base.worksLike : (CATEGORY_KINDS as readonly string[]).includes(String(d.worksLike)) || d.worksLike === "new" ? (d.worksLike as TypeDef["worksLike"]) : "new";
  return {
    id,
    name: clean(d.name) || base?.name || id,
    worksLike,
    spokenOne: clean(d.spokenOne ?? base?.spokenOne),
    spokenMany: clean(d.spokenMany ?? base?.spokenMany),
    clip: (BOX56_CLIPS as readonly string[]).includes(String(d.clip)) ? (d.clip as Box56Clip) : d.clip === "" ? "" : (base?.clip ?? ""),
    addOns: Array.isArray(d.addOns) ? [...new Set(d.addOns.map((x) => clean(x, 40)).filter((x) => x && x !== id))] : (base?.addOns ?? []),
    ...(Array.isArray(d.required) && d.required.length ? { required: [...new Set(d.required.map((x) => clean(x, 40)))].filter((x) => Array.isArray(d.addOns) && d.addOns.includes(x)) } : {}),
    offers: typeof d.offers === "boolean" ? d.offers : (base?.offers ?? false),
    on: base?.id === "other" ? true : typeof d.on === "boolean" ? d.on : true,
  };
}

/** The whole list in the Owner's order: saved types first (as saved), then any built-in type not saved yet. */
export function typeDefs(types: ItemTypes): TypeDef[] {
  const saved = (types.defs ?? []).map((d) => cleanDef(d)).filter((d): d is TypeDef => Boolean(d));
  const seen = new Set(saved.map((d) => d.id));
  return [...saved, ...BUILTIN_TYPES.filter((b) => !seen.has(b.id))];
}

/** The type a category is: the one the Owner picked from the list, else the built-in type of its kind. */
export function categoryTypeId(cat: { id: number; name: string }, types: ItemTypes): string {
  const picked = types.categoryType?.[String(cat.id)];
  if (picked && typeDefs(types).some((d) => d.id === picked)) return picked;
  return categoryKind(cat, types);
}
export function typeDefFor(cat: { id: number; name: string }, types: ItemTypes): TypeDef {
  const id = categoryTypeId(cat, types);
  const all = typeDefs(types);
  return all.find((d) => d.id === id) ?? all.find((d) => d.id === "other")!;
}
/**
 * Item 41 (Dec 2, 2026): the add-ons marked Required on a type that are missing from a booking: for each chosen
 * category, its type's required add-on types that no chosen category is. Names of the missing types, each once.
 */
export function missingRequiredAddOns(chosen: { id: number; name: string }[], types: ItemTypes): string[] {
  const all = typeDefs(types);
  const have = new Set(chosen.map((c) => categoryTypeId(c, types)));
  const out = new Set<string>();
  // audit Dec 3, 2026: a required type the Owner turned off or removed is never asked for (staff could never add it)
  for (const c of chosen)
    for (const r of typeDefFor(c, types).required ?? []) {
      const def = all.find((d) => d.id === r);
      if (def && def.on && !have.has(r)) out.add(def.name);
    }
  return [...out];
}
/** What a type works like (a new way not connected yet works like Other). */
export const kindOfType = (t: TypeDef): CategoryKind => (t.worksLike === "new" ? "other" : t.worksLike);

/** Do offers cover this category? From its type (for Payments to read in offers.ts; until then the word list decides). */
export const offersCoverFor = (cat: { id: number; name: string }, types: ItemTypes) => typeDefFor(cat, types).offers;
/** The Box 56 clip for this category's type (for the Phone Line to read in box56.ts; until then the kind decides). */
export const box56ClipFor = (cat: { id: number; name: string }, types: ItemTypes) => typeDefFor(cat, types).clip;

/** The Owner's explicit types from the setting (empty when none are set or the value is unreadable). */
export function parseItemTypes(raw: unknown): ItemTypes {
  try {
    const v = typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : {}) : raw ?? {};
    const cats = Object.fromEntries(Object.entries((v as ItemTypes).categories ?? {}).filter(([, k]) => (CATEGORY_KINDS as readonly string[]).includes(k)));
    const prods = Object.fromEntries(Object.entries((v as ItemTypes).products ?? {}).filter(([, k]) => (LASER_ROLES as readonly string[]).includes(k)));
    const out: ItemTypes = { categories: cats as ItemTypes["categories"], products: prods as ItemTypes["products"] };
    const ct = (v as ItemTypes).categoryType;
    if (ct && typeof ct === "object") out.categoryType = Object.fromEntries(Object.entries(ct).filter(([, t]) => typeof t === "string" && /^[a-z0-9_-]{1,40}$/.test(t)));
    const defs = (v as ItemTypes).defs;
    if (Array.isArray(defs)) out.defs = defs.map((d) => cleanDef(d)).filter((d): d is TypeDef => Boolean(d));
    return out;
  } catch {
    return { categories: {}, products: {} };
  }
}

/** Worked out from the category name, the way the system did before Phase 4. */
export function guessCategoryKind(name: string): CategoryKind {
  const n = name.trim();
  if (/^laser tag add-ons$/i.test(n)) return "laser_addons"; // the exact name the phone and New booking used
  if (/laser/i.test(n)) return "laser_tag";
  if (/paddle|boat/i.test(n)) return "paddle_boat";
  if (/ocean/i.test(n)) return "ocean_balls";
  if (/balloon|bounce|jump|inflatable|castle/i.test(n)) return "jumping_balloon";
  return "other";
}

/** Worked out from the item name (laser tag only), the way the laser gun pools did before Phase 4. */
export function guessLaserRole(productName: string, kind: CategoryKind): LaserRole {
  if (kind !== "laser_tag" && kind !== "laser_addons") return "none";
  const maze = /maze/i.test(productName);
  const six = /(^|\D)6(\D|$)|\bsix\b/i.test(productName);
  const four = !six && /(^|\D)4(\D|$)|\bfour\b/i.test(productName);
  if (maze) return six ? "maze_six" : four ? "maze_four" : "maze";
  return six ? "six_guns" : four ? "four_guns" : "none";
}

/** A category's kind: the Owner's choice, else worked out from its name. */
export function categoryKind(cat: { id: number; name: string }, types: ItemTypes): CategoryKind {
  return types.categories[String(cat.id)] ?? guessCategoryKind(cat.name);
}

/** A laser item's role: the Owner's choice, else worked out from its name. */
export function laserRole(p: { id: number; name: string }, kind: CategoryKind, types: ItemTypes): LaserRole {
  return types.products[String(p.id)] ?? guessLaserRole(p.name, kind);
}

/** The shared laser gun stock (pools) each role uses, the same as the name rule in availability.ts. */
export const LASER_ROLE_POOLS: Record<LaserRole, readonly ("maze" | "six" | "four")[]> = { maze_six: ["maze", "six"], maze_four: ["maze", "four"], maze: ["maze"], six_guns: ["six"], four_guns: ["four"], none: [] };

export const isMazeRole = (r: LaserRole) => r === "maze_six" || r === "maze_four" || r === "maze";

/**
 * The saved setting value for a form's choices: only the ones that differ from what the name already gives. A
 * category's pick is a type from the list (item 40); the kind it works like is kept in `categories` as before.
 */
export function itemTypesToSave(
  categories: { id: number; name: string }[],
  products: { id: number; name: string; categoryId: number }[],
  chosenCats: Record<string, string>,
  chosenProds: Record<string, string>,
  defs: TypeDef[] = BUILTIN_TYPES,
): ItemTypes {
  const out: ItemTypes = { categories: {}, products: {} };
  const kindOf = new Map<number, CategoryKind>();
  const picked: Record<string, string> = {};
  for (const c of categories) {
    const pick = chosenCats[String(c.id)];
    const def = defs.find((d) => d.id === pick);
    const k = def ? kindOfType(def) : (CATEGORY_KINDS as readonly string[]).includes(pick) ? (pick as CategoryKind) : guessCategoryKind(c.name);
    if (k !== guessCategoryKind(c.name)) out.categories[String(c.id)] = k;
    if (def && def.id !== k) picked[String(c.id)] = def.id;
    kindOf.set(c.id, k);
  }
  if (Object.keys(picked).length) out.categoryType = picked;
  for (const p of products) {
    const kind = kindOf.get(p.categoryId) ?? "other";
    const pick = chosenProds[String(p.id)];
    if (!(LASER_ROLES as readonly string[]).includes(pick)) continue;
    if (pick !== guessLaserRole(p.name, kind)) out.products[String(p.id)] = pick as LaserRole;
  }
  return out;
}

/** The list as saved: the whole list in the Owner's order, cleaned, with no repeats and no add-ons that are not in it. */
export function defsToSave(list: Partial<TypeDef>[]): TypeDef[] {
  const out = list.map((d) => cleanDef(d)).filter((d): d is TypeDef => Boolean(d));
  const ids = new Set<string>();
  const uniq = out.filter((d) => (ids.has(d.id) ? false : (ids.add(d.id), true)));
  for (const d of uniq) {
    d.addOns = d.addOns.filter((a) => ids.has(a) || isBuiltinType(a));
    if (d.required) d.required = d.required.filter((a) => d.addOns.includes(a));
    if (d.required && !d.required.length) delete d.required;
  }
  return uniq;
}

/** A new type's ID from its name (letters and numbers), never the same as one in the list. */
export function newTypeId(name: string, taken: string[]): string {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "type").slice(0, 30);
  let id = `t_${base}`;
  for (let i = 2; taken.includes(id); i++) id = `t_${base}_${i}`;
  return id;
}
