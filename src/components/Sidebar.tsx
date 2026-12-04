"use client";

import Link from "next/link";
import { screenLabel } from "@/lib/screen-labels";
import { usePathname, useSearchParams } from "next/navigation";
import { BOOK_GROUPS, bookTabHref } from "@/lib/bookkeeping-tabs";
import { Fragment, useEffect, useState } from "react";
import { CalendarSearch, BookUser, Boxes, CreditCard, Search, ArrowDownToLine, BadgePercent, BookOpen, Car, ChartColumn, FileClock, FileText, Gauge, IdCard, Landmark, List, ListOrdered, Percent, Receipt, Settings2, Wrench, CircleUser, ListChecks, CalendarDays, Contact, History, ClipboardList, Inbox, ChevronDown, ChevronRight, LayoutDashboard, Megaphone, LogOut, Menu, MessageSquare, MessageSquareText, Mic, Music, Package, PhoneCall, PhoneForwarded, PlusCircle, Settings, ShieldCheck, SlidersHorizontal, Truck, Users, Voicemail, X, type LucideIcon } from "lucide-react";
import { titleCase } from "@/lib/title-case";
import CalculatorButton from "@/components/Calculator";
import type { Role } from "@/lib/db/schema";
import { sectionFor } from "@/lib/permissions";
import { arrangeNav } from "@/lib/nav-arrange";

const O: Role[] = ["owner"];
const OS: Role[] = ["owner", "secretary"];
const ALL: Role[] = ["owner", "secretary", "delivery"];
/** [link, icon, label, roles, small group label shown above it (Bookkeeping only)] */
type Item = [string, LucideIcon, string, Role[], string?];
type Group = { title: string | null; items: Item[] };

/**
 * Side menu in titled groups (Abraham). Each role sees only the screens it can use (the server enforces the same
 * rules); a group with nothing for that role is hidden. My account and Sign out sit at the bottom.
 */
const BOOK_ICONS: Record<string, LucideIcon> = {
  overview: Gauge,
  income: ArrowDownToLine,
  invoices: FileText,
  expenses: Receipt,
  bills: FileClock,
  processor: Percent,
  stripe: Percent,
  bank: Landmark,
  tax: BadgePercent,
  equipment: Wrench,
  people: IdCard,
  mileage: Car,
  reports: ChartColumn,
  ledger: List,
  gl: BookOpen,
  settings: Settings2,
};

export const NAV_GROUPS: Group[] = [
  {
    title: null,
    items: [
      ["/admin", LayoutDashboard, "Dashboard", O],
      ["/admin/search", Search, "Search", OS], // search everything, right under Dashboard (Abraham, Nov 14, 2026)
    ],
  },
  {
    // Abraham, Nov 14, 2026: Inbox is its own group; open it to choose Email or SMS
    title: "Inbox",
    items: [
      ["/admin/inbox", Inbox, "Email", O], // info@hupupattractions.com (Owner only for now)
      ["/admin/messages", MessageSquare, "SMS", OS],
    ],
  },
  {
    title: "Orders & bookings",
    items: [
      ["/admin/calendar", CalendarDays, "Calendar", OS],
      ["/admin/orders", ClipboardList, "Orders", OS],
      ["/admin/bookings-by-date", CalendarSearch, "Bookings by Date", OS], // Abraham, Dec 1, 2026, 4:36 PM ET: every order for one date, past or future
      ["/admin/pos", PlusCircle, "New booking", OS],
      ["/admin/customers", Contact, "Customers", OS],
      ["/admin/customers/directory", BookUser, "Directory list", O], // Abraham, Nov 23, 2026: Owner only, under Customers
      ["/admin/inquiries", Inbox, "Website inquiries", OS], // new plan NP-W32 (Dec 3, 2026): leads from the website forms
      ["/admin/catalog", Package, "Catalog", O],
      ["/admin/services", Wrench, "Services", O], // the Services list (Abraham, Nov 30, 2026, 10:38 PM ET)
      ["/admin/catalog-send", FileText, "Catalog email & text", O], // Abraham, Nov 17, 2026: catalog PDF + text pictures
      ["/admin/offers", Percent, "Offers", O], // Abraham, Nov 17, 2026: offers on their own page
      ["/admin/discounts", BadgePercent, "Discounts", O], // a discount for one customer (Abraham, Nov 17-18, 2026)
      ["/admin/units", Boxes, "Equipment units", OS], // Abraham, Nov 15, 2026: Owner edits, Secretary views
    ],
  },
  {
    title: "Deliveries",
    items: [
      ["/admin/deliveries", Truck, "Deliveries", ALL],
      ["/admin/delivery-settings", SlidersHorizontal, "Delivery settings", O],
    ],
  },
  {
    title: "Phone system",
    items: [
      ["/admin/calls", PhoneCall, "Call log", OS],
      ["/admin/voicemail", Voicemail, "Voicemail", OS],
      ["/admin/campaigns", Megaphone, "Campaigns", OS],
      ["/admin/message-triggers", MessageSquareText, "Messages and triggers", O], // new plan items 33-39 (Abraham, Dec 2, 2026)
      ["/admin/phone/prompts", Mic, "Hotline prompts", O],
      ["/admin/phone/screens", Mic, "Phone screens", O], // every screen's lines and keys, set in Admin (Nov 26, 2026)
      ["/admin/phone/library", BookOpen, "Recording library", O],
      ["/admin/phone/studio", Mic, "Recording Studio", O], // Abraham, Dec 4, 2026 (switch recordingStudio, Off) // every line, how it is recorded, where it plays (Phase 3)
      ["/admin/phone/menu-order", ListOrdered, "Menu order", O], // Nov 19, 2026: the order of each menu's recordings
      ["/admin/phone/menu-names", FileText, "Menu names", O], // Q54 (Dec 1, 2026): the menu names the call log shows
      ["/admin/compliance", ShieldCheck, "Compliance", OS],
      ["/admin/phone/settings", PhoneForwarded, "Phone settings", O],
      ["/admin/phone/settings/voicemail-boxes", Voicemail, "Voicemail boxes", O], // Phone Line 9C item 20 (Dec 2, 2026): each key's box, greetings and rules
      ["/admin/phone/offers", BadgePercent, "Offers during the call", O], // Phone Line 9C item 24 (Dec 2, 2026): which offers the phone makes
      ["/admin/phone/timing", Gauge, "Phone timing", O], // every wait on the phone line (Phase 3, Nov 26, 2026)
      ["/admin/phone/music", Music, "Music", O], // Abraham, Nov 17, 2026: songs for waiting and payment
      ["/admin/phone/phonepay", CreditCard, "Sola PhonePay", O], // card payments by phone (Abraham, Nov 14, 2026)
      ["/admin/phone/card-blocks", CreditCard, "Card blocks", OS], // numbers blocked after too many declines (Nov 17, 2026)
    ],
  },
  { title: "Bookkeeping", items: BOOK_GROUPS.flatMap((g) => g.tabs.map(([tab, label]): Item => [bookTabHref(tab), BOOK_ICONS[tab] ?? List, label, O, g.label])) },
  {
    title: "Staff",
    items: [
      ["/admin/staff", Users, "Staff", O],
      ["/admin/tasks", ListChecks, "Tasks", ALL],
      ["/admin/activity", History, "Activity", O],
    ],
  },
  // Abraham, Nov 28, 2026, 11:49 PM: the settings pages are now inside the one "Settings" entry at the bottom
];
// Settings (Abraham, Nov 28, 2026, 11:49 PM): at the end of the menu, right above My account and Sign out, Owner only
export const NAV_BOTTOM: Item[] = [["/admin/owner-settings", Settings, "Settings", O], ["/admin/account", CircleUser, "My account", OS]];

/** The groups (and items) this role may see; empty groups are dropped. */
export function navFor(role: Role, sections: string[] | null = null, extra: string[] = []): Group[] {
  // roles and permissions (Abraham, Dec 1, 2026): someone other than the Owner sees exactly the screens ticked for them
  const shown = ([href, , , roles]: Item) => {
    if (extra.includes(href)) return true; // M1 alternative: Hotline prompts for drafts, when the Owner's switch is on
    if (role === "owner" || !sections) return roles.includes(role);
    const sec = sectionFor(href);
    return sec ? sections.includes(sec) : roles.includes(role);
  };
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter(shown) })).filter((g) => g.items.length > 0);
}

/** Group a section's items into folders by their small group name (items without one stay as plain links). */
export function folders(items: Item[]): { label: string | null; items: Item[] }[] {
  const out: { label: string | null; items: Item[] }[] = [];
  for (const it of items) {
    const label = it[4] ?? null;
    const last = out.at(-1);
    if (last && last.label === label && label !== null) last.items.push(it);
    else out.push({ label, items: [it] });
  }
  return out;
}

/** Is this menu item the page that's open? Bookkeeping pages are told apart by their tab (no tab = Overview). */
export const isActive = (path: string, href: string, tab: string | null = null) => {
  const [base, query] = href.split("?");
  if (query) {
    const want = new URLSearchParams(query).get("tab");
    return path === base && (tab || "overview") === want;
  }
  if (href === "/admin") return path === "/admin";
  if (!(path === href || path.startsWith(href + "/"))) return false;
  // A more exact menu item wins (Directory list, not Customers, on /admin/customers/directory)
  return !NAV_GROUPS.some((g) => g.items.some(([h]) => !h.includes("?") && h.length > href.length && h.startsWith(href + "/") && (path === h || path.startsWith(h + "/"))));
};

/** Staff navigation: navy bar, yellow marker on the current page. Hidden when printing. */
/** `bookNames`: the Bookkeeping tab names in the Owner's words (Settings > Wording), from the layout. */
export default function Sidebar({ logout, role = "owner", sections = null, name, taskBadge, inboxUnread = 0, bookNames, extra = [], menu, renames = [] }: { logout: () => Promise<void>; role?: Role; sections?: string[] | null; name?: string; taskBadge?: { open: number; overdue: number }; inboxUnread?: number; bookNames?: Record<string, string>; extra?: string[]; /** decided item A12 (empty = the decided menu) */ menu?: { order: string; hidden: string[] }; /** new plan A837: the Owner's label renames (empty = as today) */ renames?: [string, string][] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const tab = useSearchParams()?.get("tab") ?? null;
  const active = (href: string) => isActive(path, href, tab);
  // Decided item B1 alternative: a Bookkeeping tab given no name (the simple view) is left out of the menu
  const groups0 = navFor(role, sections, extra).map((g) => ({ ...g, items: g.items.filter(([href]) => !(href.startsWith("/admin/bookkeeping?tab=") && bookNames?.[href.slice("/admin/bookkeeping?tab=".length)] === "")) }));
  // decided item A12: the Owner's order and the entries hidden for this role (nothing set: the decided menu)
  const groups = menu && (menu.order.trim() || menu.hidden.length) ? arrangeNav(groups0, (it) => it[2], menu.order, menu.hidden) : groups0;
  // Which groups are open: the group of the current page starts open; a click opens or closes any group.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Bookkeeping folders: the one the Owner clicked open ("" = all closed); otherwise the one holding the open page.
  const [folder, setFolder] = useState<string | null>(null);
  useEffect(() => setFolder(null), [path, tab]); // after moving to a page, its folder is the open one
  const folderOpen = (label: string, items: Item[]) => (folder === null ? items.some(([href]) => active(href)) : folder === label);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("hupup-nav-groups") || "{}");
      if (saved && typeof saved === "object") setToggled(saved);
    } catch {}
  }, []);
  const isOpen = (g: Group) => {
    const here = g.items.some(([href]) => active(href) || path.startsWith(href.split("?")[0] + "/"));
    return here || (g.title ? toggled[g.title] === true : true);
  };
  const toggle = (title: string, now: boolean) => {
    const next = { ...toggled, [title]: !now };
    setToggled(next);
    try {
      localStorage.setItem("hupup-nav-groups", JSON.stringify(next));
    } catch {}
  };
  const link = ([href, Icon, defaultLabel]: Item) => {
    const on = active(href);
    const tab = href.startsWith("/admin/bookkeeping?tab=") ? href.slice("/admin/bookkeeping?tab=".length) : null;
    const label = screenLabel((tab && bookNames?.[tab]) || defaultLabel, renames);
    return (
      <Link
        key={href}
        href={href}
        onClick={() => setOpen(false)}
        aria-current={on ? "page" : undefined}
        className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold transition ${on ? "bg-white/10 text-white" : "text-white/75 hover:bg-white/5 hover:text-white"}`}
      >
        {on && <span className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-sun" aria-hidden />}
        <Icon className={`h-[18px] w-[18px] shrink-0 ${on ? "text-sun" : "text-sky"}`} strokeWidth={2} aria-hidden />
        {label}
        {href === "/admin/inbox" && inboxUnread > 0 && (
          <span data-inbox-badge className="ml-auto rounded-full bg-sun px-2 py-0.5 text-xs font-bold text-navy" title={`${inboxUnread} unread email${inboxUnread === 1 ? "" : "s"}`}>
            {inboxUnread}
            <span className="sr-only"> unread emails</span>
          </span>
        )}
        {href === "/admin/tasks" && taskBadge && taskBadge.open > 0 && (
          <span
            data-task-badge
            className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold ${taskBadge.overdue ? "bg-[#C83A2F] text-white" : "bg-white/15 text-white"}`}
            title={`${taskBadge.open} open task${taskBadge.open === 1 ? "" : "s"}${taskBadge.overdue ? `, ${taskBadge.overdue} overdue` : ""}`}
          >
            {taskBadge.open}
            <span className="sr-only"> open tasks{taskBadge.overdue ? `, ${taskBadge.overdue} overdue` : ""}</span>
          </span>
        )}
      </Link>
    );
  };
  return (
    <>
      <div className="no-print sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 text-white lg:hidden">
        <span className="font-display text-lg font-extrabold tracking-tight">
          Hup Up <span className="text-sun">Attractions</span>
        </span>
        <div className="flex items-center gap-1">
          {/* Plain calculator (Abraham, Dec 1, 2026, 4:07 PM ET): on every Admin page, phone top bar */}
          <CalculatorButton bar quote={role !== "delivery"} />
          <button onClick={() => setOpen(!open)} className="rounded-lg p-2 hover:bg-white/10" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>
      <aside className={`${open ? "block" : "hidden"} no-print bg-navy px-3 py-5 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:overflow-y-auto`}>
        {/* Centered under the logo on desktop and in the phone menu (Abraham) */}
        <div className="mb-8 flex flex-col items-center px-1 text-center" data-sidebar-head>
          {/* Logo on a white panel (never directly on navy) */}
          <div className="w-full rounded-xl bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/hupup-logo-h96@1x.png" srcSet="/brand/hupup-logo-h96@1x.png 1x, /brand/hupup-logo-h96@2x.png 2x, /brand/hupup-logo-h96@3x.png 3x" width={91} height={96} alt="Hup Up Attractions" className="mx-auto h-24 w-auto" />
          </div>
          <div className="mt-3 w-full text-center text-xs font-semibold tracking-[0.16em] text-sky">Staff Portal</div>
          {name && <div className="mt-2 w-full text-center text-sm font-bold text-white">{name}</div>}
          <div className="w-full text-center text-xs capitalize text-white/70">{role}</div>
        </div>
        <nav aria-label="Admin menu">
          {groups.map((g) => {
            if (!g.title) return <div key="top" className="space-y-0.5">{g.items.map(link)}</div>;
            const openNow = isOpen(g);
            const id = `nav-${g.title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
            return (
              <div key={g.title} data-nav-group={g.title} className="mt-4">
                <button
                  type="button"
                  onClick={() => toggle(g.title!, openNow)}
                  aria-expanded={openNow}
                  aria-controls={id}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-[15px] font-semibold text-white/75 transition hover:bg-white/5 hover:text-white"
                >
                  {titleCase(g.title!)}
                  <ChevronDown className={`h-3.5 w-3.5 transition ${openNow ? "" : "-rotate-90"}`} aria-hidden />
                </button>
                {openNow && (
                  <div id={id} className="mt-1 space-y-0.5">
                    {/* Bookkeeping: items sit in folders (Money in, Money out, ...); only one folder opens at a time */}
                    {folders(g.items).map(({ label, items }) =>
                      label === null ? (
                        <Fragment key={items[0][0]}>{items.map(link)}</Fragment>
                      ) : (
                        <div key={label} data-nav-folder={label}>
                          <button
                            type="button"
                            onClick={() => setFolder(folderOpen(label, items) ? "" : label)}
                            aria-expanded={folderOpen(label, items)}
                            className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-[15px] font-semibold text-white/75 transition hover:bg-white/5 hover:text-white"
                          >
                            {screenLabel(label, renames)}
                            <ChevronRight className={`h-4 w-4 transition ${folderOpen(label, items) ? "rotate-90" : ""}`} aria-hidden />
                          </button>
                          {folderOpen(label, items) && <div className="ml-4 space-y-0.5 border-l border-white/10 pl-1">{items.map(link)}</div>}
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="mt-8 space-y-0.5 border-t border-white/10 pt-3 lg:mt-auto">
          {/* Plain calculator (Abraham, Dec 1, 2026, 4:07 PM ET): the menu button on a computer (the phone has it in the top bar) */}
          <div className="hidden lg:block" data-calculator-menu><CalculatorButton quote={role !== "delivery"} /></div>
          {NAV_BOTTOM.filter(([, , , roles]) => roles.includes(role)).map(link)}
          {/* decided item A3: All Settings to look at (read only) for the Secretary, while the Owner's switch is on */}
          {role === "secretary" && extra.includes("/admin/config") && link(["/admin/config", Settings, "All Settings (View Only)", ["secretary"]])}
        </div>
        <form action={logout} className="mt-1">
          <button className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white/70 hover:bg-white/5 hover:text-white">
            <LogOut className="h-4 w-4" aria-hidden /> Sign Out
          </button>
        </form>
      </aside>
    </>
  );
}
