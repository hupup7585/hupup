/** CR-2: the packageContents setting, read and checked (no database; safe for the settings list). See packages.ts. */
export type PackageContents = Map<number, Map<number, number>>; // package product id -> content product id -> units per package

const posInt = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
};

const MSG = 'Empty, or a list like {"40": {"12": 1, "13": 2}} (package item number: each item in it and how many).';

/**
 * Read the packageContents setting (a JSON string or an object): {"<package id>": {"<item id>": units, ...}}. Bad
 * entries are left out and never throws. One level only: an item that is itself a package is left out of another
 * package, and a package never contains itself.
 */
export function parsePackageContents(raw: unknown): PackageContents {
  const out: PackageContents = new Map();
  let obj: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return out;
    try {
      obj = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  const entries = Object.entries(obj as Record<string, unknown>);
  const packageIds = new Set(entries.map(([k]) => posInt(k)).filter((n): n is number => n !== null));
  for (const [k, list] of entries) {
    const pkg = posInt(k);
    if (!pkg || !list || typeof list !== "object" || Array.isArray(list)) continue;
    const contents = new Map<number, number>();
    for (const [c, n] of Object.entries(list as Record<string, unknown>)) {
      const item = posInt(c);
      const units = posInt(n);
      if (!item || !units || item === pkg || packageIds.has(item)) continue;
      contents.set(item, (contents.get(item) ?? 0) + units);
    }
    if (contents.size) out.set(pkg, contents);
  }
  return out;
}

/** Admin check for the packageContents setting: null when fine, else what is wrong. */
export function packageContentsRule(v: string): string | null {
  if (!v.trim()) return null;
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== "object" || Array.isArray(o)) return MSG;
    const keys = new Set(Object.keys(o).map(Number));
    for (const [k, list] of Object.entries(o as Record<string, unknown>)) {
      if (!posInt(k) || !list || typeof list !== "object" || Array.isArray(list)) return MSG;
      for (const [c, n] of Object.entries(list as Record<string, unknown>)) {
        if (!posInt(c) || !posInt(n)) return MSG;
        if (Number(c) === Number(k)) return "A package cannot contain itself.";
        if (keys.has(Number(c))) return "A package cannot contain another package.";
      }
    }
    return null;
  } catch {
    return MSG;
  }
}
