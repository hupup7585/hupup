import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NAV_GROUPS, folders, isActive, navFor } from "@/components/Sidebar";

/* Admin side menu in titled groups (Abraham). */
const titles = (role: "owner" | "secretary" | "delivery") => navFor(role).map((g) => g.title);
const labels = (role: "owner" | "secretary" | "delivery") => Object.fromEntries(navFor(role).map((g) => [g.title ?? "top", g.items.map(([, , l]) => l)]));

describe("grouped admin menu", () => {
  it("Owner sees every group in Abraham's order and items", () => {
    // Nov 28, 2026, 11:49 PM: the settings pages moved into the one "Settings" entry at the bottom (tests/owner-settings.test.ts)
    expect(titles("owner")).toEqual([null, "Inbox", "Orders & bookings", "Deliveries", "Phone system", "Bookkeeping", "Staff"]);
    expect(labels("owner")).toEqual({
      top: ["Dashboard", "Search"],
      Inbox: ["Email", "SMS"], // Inbox: info@ (Abraham, Nov 12, 2026; Owner only)
      "Orders & bookings": ["Calendar", "Orders", "Bookings by Date", "New booking", "Customers", "Directory list", "Website inquiries", "Catalog", "Services", "Catalog email & text", "Offers", "Discounts", "Equipment units"],
      Deliveries: ["Deliveries", "Delivery settings"],
      "Phone system": ["Call log", "Voicemail", "Campaigns", "Messages and triggers", "Hotline prompts", "Phone screens", "Recording library", "Recording Studio", "Menu order", "Menu names", "Compliance", "Phone settings", "Voicemail boxes", "Offers during the call", "Phone timing", "Music", "Sola PhonePay", "Card blocks"],
      Bookkeeping: ["Overview", "Income", "Payments", "Invoices", "Expenses", "Bills I owe", "Refunds", "Sola fees", "Stripe fees", "Bank & card", "Sales tax", "Equipment", "Staff & 1099", "Mileage", "Reports", "All entries", "General ledger", "Settings"],
      Staff: ["Staff", "Tasks", "Activity"],
    });
  });

  it("role rules: Secretary and Delivery see only their items; empty groups are hidden", () => {
    expect(labels("secretary")).toEqual({
      top: ["Search"],
      Inbox: ["SMS"],
      "Orders & bookings": ["Calendar", "Orders", "Bookings by Date", "New booking", "Customers", "Website inquiries", "Equipment units"],
      Deliveries: ["Deliveries"],
      "Phone system": ["Call log", "Voicemail", "Campaigns", "Compliance", "Card blocks"],
      Staff: ["Tasks"],
    });
    expect(labels("delivery")).toEqual({ Deliveries: ["Deliveries"], Staff: ["Tasks"] });
  });

  it("current page's group stays open; titles are small light-blue capitals; groups toggle; same menu on phone; account and sign out at the bottom", () => {
    expect(isActive("/admin/phone/settings", "/admin/phone/settings")).toBe(true);
    expect(isActive("/admin/phone/settings", "/admin/phone/prompts")).toBe(false);
    expect(isActive("/admin/delivery-settings", "/admin/deliveries")).toBe(false);
    expect(isActive("/admin/orders/12", "/admin/orders")).toBe(true);
    const s = readFileSync("src/components/Sidebar.tsx", "utf8");
    // Section titles look like "Dashboard" (same size, weight, color), in capital letters, no wide spacing
    expect(s).toContain("px-3 py-2.5 text-[15px] font-semibold text-white/75"); // capitals guide (Nov 30, 2026): no uppercase styling, the titles in Title Case
    expect(s).toContain("{titleCase(g.title!)}");
    expect(s).not.toContain("tracking-[0.14em] text-sky");
    expect(s).toContain('data-nav-group={g.title} className="mt-4"');
    expect(s).toContain("aria-expanded={openNow}");
    expect(s).toContain("return here || (g.title ? toggled[g.title] === true : true);");
    expect(s.indexOf("NAV_BOTTOM.filter")).toBeLessThan(s.indexOf("<form action={logout}"));
    expect(NAV_GROUPS.flatMap((g) => g.items).some(([h]) => h === "/admin/account")).toBe(false);
  });

  it("the old Settings page is split by topic", () => {
    const general = readFileSync("src/app/admin/(app)/settings/page.tsx", "utf8");
    expect(general).toContain("General Settings");
    for (const moved of ["<RoutingForm", "<BlockingForm", "<RecordingForm", "<StockAddressForm", "<CalendarSettingsForm"]) expect(general).not.toContain(moved);
    const phone = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    for (const f of ["<RoutingForm", "<BlockingForm", "<RecordingForm", "Twilio Phone Number Setup", "await requireOwner("]) expect(phone).toContain(f);
    const del = readFileSync("src/app/admin/(app)/delivery-settings/page.tsx", "utf8");
    for (const f of ["<DeliveryPricingForm", "<StockAddressForm", "DELIVERY_TEMPLATES", "await requireOwner("]) expect(del).toContain(f);
    expect(readFileSync("src/app/admin/(app)/holidays/page.tsx", "utf8")).toContain("<CalendarSettingsForm");
    const act = readFileSync("src/app/admin/(app)/settings/pricing-actions.ts", "utf8");
    expect(act.match(/await requireOwner\("[^"]+"\)/g)).toHaveLength(2);
    expect(act).toContain("auditLog");
  });
});

describe("Bookkeeping in the side menu (Abraham, Nov 9, 2026)", () => {
  it("every Bookkeeping page is its own item with its own link, in small groups; the open page is marked", async () => {
    const { BOOK_GROUPS } = await import("@/lib/bookkeeping-tabs");
    expect(BOOK_GROUPS.map((g) => [g.label, g.tabs.map(([, l]) => l)])).toEqual([
      ["Money in", ["Overview", "Income", "Payments", "Invoices"]],
      ["Money out", ["Expenses", "Bills I owe", "Refunds", "Sola fees", "Stripe fees"]],
      ["Bank and tax", ["Bank & card", "Sales tax"]],
      ["Business", ["Equipment", "Staff & 1099", "Mileage"]],
      ["Records", ["Reports", "All entries", "General ledger", "Settings"]],
    ]);
    const book = navFor("owner").find((g) => g.title === "Bookkeeping")!;
    expect(book.items.map(([h]) => h)).toContain("/admin/bookkeeping?tab=bills");
    expect(book.items.every(([, , , , sub]) => Boolean(sub))).toBe(true);
    expect(isActive("/admin/bookkeeping", "/admin/bookkeeping?tab=bills", "bills")).toBe(true);
    expect(isActive("/admin/bookkeeping", "/admin/bookkeeping?tab=bills", "income")).toBe(false);
    expect(isActive("/admin/bookkeeping", "/admin/bookkeeping?tab=overview", null)).toBe(true);
    // Folders (Abraham): Money in, Money out, Bank and tax, Business, Records, each holding its own pages
    expect(folders(book.items).map((f) => [f.label, f.items.length])).toEqual([["Money in", 4], ["Money out", 5], ["Bank and tax", 2], ["Business", 3], ["Records", 4]]);
    const sb = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(sb).toContain("data-nav-folder={label}");
    expect(sb).toContain('onClick={() => setFolder(folderOpen(label, items) ? "" : label)}'); // only one open; click again closes
    expect(sb).toContain("folder === null ? items.some(([href]) => active(href)) : folder === label"); // the open page's folder stays open
    expect(sb).toContain('className="ml-4 space-y-0.5 border-l border-white/10 pl-1"'); // items slightly indented
    expect(sb).not.toContain("data-nav-sublabel");
  });
  it("each page's big title is its own name; the tab row shows only on phones", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain("data-book-title>{(await import(\"@/lib/bookkeeping-tab-names\")).bookTabNames()[tab] ?? bookTabLabel(tab)}</h1>"); // the name in the Owner's words (Settings > Wording)
    expect(page).toContain('className="mb-5 flex flex-wrap gap-2 lg:hidden" aria-label="Bookkeeping sections"');
  });
});
