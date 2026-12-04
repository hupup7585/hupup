import type { Role } from "@/lib/db/schema";

/**
 * Staff roles and permissions (Abraham, Dec 1, 2026, 10:31 PM ET), fully Owner-controlled in Admin > Staff > Roles:
 *  - The Owner creates, renames and removes roles (any name), and ticks exactly what each role can see (each Admin
 *    section) and do (each listed action). Nothing is hard-coded except: the Owner can do everything.
 *  - Per-person override: the Owner gives or takes away one item for one person, on top of their role.
 *  - Secretary and Delivery stay as preset roles the Owner can edit (their ticks start as what they could do before).
 *  - Leah's default (Q61): a Secretary can approve items (wording, orders, settings); money and charges, refunds, prices
 *    and adding or changing staff stay with the Owner unless he ticks them.
 *  - Edit Order on Delivered or Picked-up orders (Q56): add items only by default; the full edit is its own tick.
 * A section's key is its Admin address; an action's key starts with "action:". "refunds" keeps its older key.
 */
export type Perm = { key: string; label: string; group: string };

/** Every Admin section (the side menu), in menu order. "owner" = only the Owner could open it before roles existed. */
export const SECTIONS: (Perm & { before: Role[] })[] = [
  { key: "/admin", label: "Dashboard", group: "Main", before: ["owner"] },
  { key: "/admin/search", label: "Search", group: "Main", before: ["owner", "secretary"] },
  { key: "/admin/inbox", label: "Email", group: "Inbox", before: ["owner"] },
  { key: "/admin/messages", label: "SMS", group: "Inbox", before: ["owner", "secretary"] },
  { key: "/admin/calendar", label: "Calendar", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/orders", label: "Orders", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/bookings-by-date", label: "Bookings by Date", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/pos", label: "New Booking", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/customers", label: "Customers", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/customers/directory", label: "Directory List", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/inquiries", label: "Website Inquiries", group: "Orders & Bookings", before: ["owner", "secretary"] }, // new plan NP-W32 (Dec 3, 2026)
  { key: "/admin/catalog", label: "Catalog", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/services", label: "Services", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/catalog-send", label: "Catalog Email & Text", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/offers", label: "Offers", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/discounts", label: "Discounts", group: "Orders & Bookings", before: ["owner"] },
  { key: "/admin/units", label: "Equipment Units", group: "Orders & Bookings", before: ["owner", "secretary"] },
  { key: "/admin/deliveries", label: "Deliveries", group: "Deliveries", before: ["owner", "secretary", "delivery"] },
  { key: "/admin/delivery-settings", label: "Delivery Settings", group: "Deliveries", before: ["owner"] },
  { key: "/admin/calls", label: "Call Log", group: "Phone System", before: ["owner", "secretary"] },
  { key: "/admin/voicemail", label: "Voicemail", group: "Phone System", before: ["owner", "secretary"] },
  { key: "/admin/campaigns", label: "Campaigns (Texts)", group: "Phone System", before: ["owner", "secretary"] },
  { key: "/admin/phone/prompts", label: "Hotline Prompts and Recordings", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/screens", label: "Phone Screens", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/library", label: "Recording Library", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/studio", label: "Recording Studio", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/menu-order", label: "Menu Order", group: "Phone System", before: ["owner"] },
  { key: "/admin/compliance", label: "Compliance", group: "Phone System", before: ["owner", "secretary"] },
  { key: "/admin/phone/settings", label: "Phone Settings", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/timing", label: "Phone Timing", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/music", label: "Music", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/phonepay", label: "Sola PhonePay", group: "Phone System", before: ["owner"] },
  { key: "/admin/phone/card-blocks", label: "Card Blocks", group: "Phone System", before: ["owner", "secretary"] },
  { key: "/admin/bookkeeping", label: "Books (Bookkeeping)", group: "Bookkeeping", before: ["owner"] },
  { key: "/admin/staff", label: "Staff Page", group: "Staff", before: ["owner"] },
  { key: "/admin/tasks", label: "Tasks", group: "Staff", before: ["owner", "secretary", "delivery"] },
  { key: "/admin/activity", label: "Activity", group: "Staff", before: ["owner"] },
  { key: "/admin/owner-settings", label: "Settings (All Settings, Hours, Website, Keys, Status)", group: "Settings", before: ["owner"] },
];

/** Admin pages outside the side menu, and the section they belong to. */
const EXTRA_PATHS: [string, string][] = [
  ["/admin/config", "/admin/owner-settings"],
  ["/admin/settings", "/admin/owner-settings"],
  ["/admin/status", "/admin/owner-settings"],
  ["/admin/keys", "/admin/owner-settings"],
  ["/admin/hours", "/admin/owner-settings"],
  ["/admin/holidays", "/admin/owner-settings"],
  ["/admin/website", "/admin/owner-settings"],
  ["/admin/phone/screens/recordings", "/admin/phone/screens"],
  ["/admin/phone/screens/changing-parts", "/admin/phone/screens"], // new plan 3H (Dec 2, 2026)
  ["/admin/phone/screens/combined", "/admin/phone/screens"], // new plan 3C item 8 (Dec 2, 2026)
  ["/admin/phone/screens/building-blocks", "/admin/phone/screens"], // new plan 3E (Dec 2, 2026)
  ["/admin/phone/prompts/slots", "/admin/phone/prompts"],
];

/** Actions inside sections (each its own tick). */
export const ACTIONS: Perm[] = [
  { key: "action:editOrderAdd", label: "Edit Order on Delivered or Picked-up orders: add items", group: "Orders" },
  { key: "action:editOrderFull", label: "Edit Order on Delivered or Picked-up orders: full edit (remove items, date, address, prices)", group: "Orders" },
  { key: "action:approveOrders", label: "Approve orders", group: "Approvals" },
  { key: "action:approveWording", label: "Approve wording", group: "Approvals" },
  { key: "action:approveSettings", label: "Approve settings", group: "Approvals" },
  { key: "action:charge", label: "Money and charges (charge cards, record payments)", group: "Money" },
  { key: "action:recordPayments", label: "Record Cash, Check and Other Payments (Not Card Charges)", group: "Money" }, // deep check AD-04 (b)
  { key: "refunds", label: "Can Refund", group: "Money" },
  { key: "action:correctPayment", label: "Correct a recorded payment amount", group: "Money" },
  // Books deep check B-01 (Dec 3, 2026)
  { key: "action:booksWrite", label: "Books: add and correct entries, lock months", group: "Bookkeeping" },
  { key: "action:booksExport", label: "Books: download reports", group: "Bookkeeping" },
  { key: "action:prices", label: "Change prices", group: "Money" },
  // new plan WF-4.1 (Dec 3, 2026): dashboard cards follow each person's permissions; the sales and money cards need this
  // new plan WF-6 (Dec 3, 2026): used only when the Owner turns on "Tax exempt: needs the Mark Orders Tax-Exempt tick"
  { key: "action:taxExempt", label: "Mark Orders Tax-Exempt", group: "Money" },
  // new plan WF-37 (Dec 3, 2026): used only while the Owner's switch "Sales tax by hand on an order" is on; never for Delivery
  { key: "action:taxOverride", label: "Change an Order's Sales Tax by Hand", group: "Money" },
  { key: "action:dashboardMoney", label: "Dashboard: Sales and Money Figures", group: "Money" },
  { key: "action:twoStepRequired", label: "Must Use Two-Step Sign-in", group: "Staff" },
  { key: "action:manageStaff", label: "Add and change staff (email, phone, username, PIN)", group: "Staff" },
  { key: "action:manageRoles", label: "Roles and permissions", group: "Staff" },
  { key: "action:liftLock", label: "Lift Sign-In Lock", group: "Staff" },
  // feature register A599 (Dec 3, 2026): used only while the Owner's switch "Look-Only Sign-Ins" is on
  { key: "action:readOnly", label: "Look Only: Every Change Is Refused", group: "Staff" },
  // deep check A-06 (Dec 3, 2026): anyone with this tick is in the driver lists (Delivery logins always are, as before)
  { key: "action:driver", label: "Can Be Assigned Delivery Stops", group: "Deliveries" },
  { key: "action:renameMenus", label: "Rename phone menu names (call log)", group: "Phone System" },
];

export const ALL_PERMS: Perm[] = [...SECTIONS, ...ACTIONS];
const KNOWN = new Set(ALL_PERMS.map((p) => p.key));
export const isPerm = (k: string) => KNOWN.has(k);

/** What the preset roles start with: what each could do before roles existed, plus Leah's approvals (Q61). */
export const PRESET_PERMS: Record<"secretary" | "delivery", string[]> = {
  secretary: [...SECTIONS.filter((s) => s.before.includes("secretary")).map((s) => s.key), "action:editOrderAdd", "action:approveOrders", "action:approveWording", "action:approveSettings"],
  delivery: [...SECTIONS.filter((s) => s.before.includes("delivery")).map((s) => s.key), "action:driver"],
};

/**
 * New plan WF-13-2 / WF-13-4 (Website-First p.9, Dec 3, 2026): ready-made starting ticks for two more kinds of role,
 * offered under "Copy Ticks From" when the Owner adds a role. They are only a start: the Owner ticks or unticks
 * anything after, and nothing changes for any existing role or person.
 * - Manager: everything the Secretary preset has, plus Dashboard, Catalog, Services, Offers, Delivery Settings and
 *   Activity. Money powers (charges, refunds, prices, payment corrections, dashboard money figures) are not ticked;
 *   the Owner gives exactly the ones he wants.
 * - Bookkeeping: Books with adding entries and downloading reports, plus Orders, Customers and Search to look things up.
 */
export const ROLE_TEMPLATES: Record<"manager" | "bookkeeping", { label: string; perms: string[] }> = {
  manager: { label: "Manager (Starting Ticks)", perms: [...PRESET_PERMS.secretary, "/admin", "/admin/catalog", "/admin/services", "/admin/offers", "/admin/delivery-settings", "/admin/activity", "/admin/discounts"] },
  bookkeeping: { label: "Bookkeeping (Starting Ticks)", perms: ["/admin/bookkeeping", "action:booksWrite", "action:booksExport", "/admin/orders", "/admin/customers", "/admin/search"] },
};

/** The section an Admin address belongs to (the longest matching one), or null (not a section: sign-in, account, API). */
export function sectionFor(path: string): string | null {
  const p = (path.split("?")[0] || "/").replace(/\/+$/, "") || "/";
  if (!p.startsWith("/admin")) return null;
  let best: string | null = null;
  for (const [extra, sec] of EXTRA_PATHS) if ((p === extra || p.startsWith(extra + "/")) && (!best || extra.length > best.length)) best = sec;
  if (best) return best;
  let hit = "";
  for (const s of SECTIONS) {
    if (s.key === "/admin") continue;
    if ((p === s.key || p.startsWith(s.key + "/")) && s.key.length > hit.length) hit = s.key;
  }
  if (hit) return hit;
  return p === "/admin" ? "/admin" : null;
}

/** The Owner had this section to himself before roles existed. */
export const ownerOnlyBefore = (section: string) => {
  const s = SECTIONS.find((x) => x.key === section);
  return Boolean(s && !s.before.includes("secretary") && !s.before.includes("delivery"));
};

/** A role's permissions with a person's own changes on top. */
export function effective(rolePerms: Iterable<string>, overrides: { permission: string; allowed: boolean }[]): Set<string> {
  const out = new Set([...rolePerms].filter(isPerm));
  for (const o of overrides) {
    if (!isPerm(o.permission)) continue;
    if (o.allowed) out.add(o.permission);
    else out.delete(o.permission);
  }
  return out;
}

/**
 * The base the rest of Admin still reads (role "secretary" or "delivery"): a role whose only screens are Deliveries,
 * Tasks or neither works like Delivery; any other role works like Secretary.
 */
export function baseFor(perms: Iterable<string>): Exclude<Role, "owner"> {
  const sections = [...perms].filter((k) => k.startsWith("/admin"));
  return sections.every((k) => k === "/admin/deliveries" || k === "/admin/tasks") ? "delivery" : "secretary";
}

/** The first screen a person can open (their home after signing in or when a screen is not theirs). */
export function homeFrom(perms: Set<string>, role: Role): string {
  if (role === "owner") return "/admin";
  const order = ["/admin/calendar", "/admin/deliveries", "/admin/orders", ...SECTIONS.map((s) => s.key)];
  return order.find((k) => perms.has(k)) ?? "/admin/account";
}
