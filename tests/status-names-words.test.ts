import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 4 (staff screen words): the order status names (Awaiting payment, Confirmed, On hold...) are on
   Settings > Wording, "Order status names"; the badge, the orders filter and the order history use the Owner's names. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { clearWordsCache, loadWords, WORD_DEFS, WORD_KEY, WORD_SECTIONS } from "@/lib/customer-words";
import { STATUS_LABEL, StatusBadge, statusName } from "@/components/StatusBadge";
import { STATUS_LABEL as HISTORY_LABEL } from "@/lib/status-history";
import { saveSetting } from "@/lib/settings";

describe("order status names on Settings > Wording", () => {
  it("every status has a word with a plain explanation; the names start as before", () => {
    const ids = WORD_DEFS.filter((d) => d.section === "status").map((d) => d.id);
    expect(ids).toHaveLength(12); // + Card Approved, Card Declined, Order Confirmed (Abraham, Dec 2, 2026, 3:01 PM ET)
    expect(WORD_SECTIONS.status.title).toBe("Order status names (staff screens only)");
    expect(WORD_DEFS.filter((d) => d.section === "status").every((d) => d.explain.length > 10)).toBe(true);
    expect(STATUS_LABEL.PENDING_PAYMENT).toBe("Awaiting payment");
    expect(STATUS_LABEL.HOLD).toBe("On hold · in call");
    expect(Object.keys(STATUS_LABEL)).toContain("CONFIRMED");
    expect(statusName("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("a changed name shows on the badge, the orders filter and the order history", async () => {
    await saveSetting(WORD_KEY("status.PENDING_PAYMENT") as never, "Pending payment" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(STATUS_LABEL.PENDING_PAYMENT).toBe("Pending payment");
    expect(HISTORY_LABEL.PENDING_PAYMENT).toBe("Pending payment");
    expect(renderToStaticMarkup(StatusBadge({ status: "PENDING_PAYMENT" }))).toContain("Pending payment");
    expect(STATUS_LABEL.CONFIRMED).toBe("Confirmed");
  });

  it("every page that shows a status name loads the Owner's words first", () => {
    for (const p of ["orders/[id]", "orders", "calls", "customers/[id]", "search", "", "calendar"]) {
      expect(readFileSync(`src/app/admin/(app)/${p ? `${p}/` : ""}page.tsx`, "utf8"), p).toContain("loadWords()");
    }
  });
});

describe("equipment unit status names on Settings > Wording", () => {
  it("start as before, each explained; a changed name shows; the units page loads the words", async () => {
    const { UNIT_STATUS_LABEL } = await import("@/lib/units");
    expect(WORD_DEFS.filter((d) => d.section === "unitstatus")).toHaveLength(5);
    expect(UNIT_STATUS_LABEL.maintenance).toBe("Under maintenance");
    await saveSetting(WORD_KEY("unitstatus.maintenance") as never, "Being fixed" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(UNIT_STATUS_LABEL.maintenance).toBe("Being fixed");
    expect(UNIT_STATUS_LABEL.available).toBe("Available");
    expect(readFileSync("src/app/admin/(app)/units/page.tsx", "utf8")).toContain("loadWords()");
  });
});

describe("Orders list column names on Settings > Wording", () => {
  it("eight column names, the same as before, each explained; the Orders list reads them", async () => {
    const { word } = await import("@/lib/customer-words");
    const cols = WORD_DEFS.filter((d) => d.section === "orderscols");
    // + Placed By (Abraham, Nov 30, 2026, 10:49 PM ET)
    expect(cols.map((d) => d.text)).toEqual(["Order number", "Customer", "Event → pickup", "Items", "Channel", "Total", "Paid", "Status", "Placed By"]);
    expect(word("orderscols.dates")).toBe("Event → pickup");
    const page = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(page).toContain("word(`orderscols.${c}`)");
    expect(page).not.toContain('<th className="th">Order number</th>');
  });
});

describe("Calendar words on Settings > Wording", () => {
  it("the heading, help line, buttons and color key start as before and the Calendar reads them", async () => {
    const { word } = await import("@/lib/customer-words");
    expect(WORD_DEFS.filter((d) => d.section === "calendar")).toHaveLength(11);
    expect(word("calendar.title")).toBe("Availability");
    expect(word("calendar.legendCart")).toBe("Held in a live phone cart");
    const page = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    for (const k of ["title", "help", "thisWeek", "today", "legendAvailable", "legendBooked", "legendPickup", "legendCart", "legendOver", "clickHint", "onHold"]) expect(page).toContain(`word("calendar.${k}")`);
    expect(page).not.toContain("Click a green cell");
  });
});

describe("Customers list column names on Settings > Wording", () => {
  it("six column names, the same as before; the Customers list loads and reads them", () => {
    expect(WORD_DEFS.filter((d) => d.section === "customercols").map((d) => d.text)).toEqual(["Name", "Phone", "Email", "Bookings", "Last event", "Texts"]);
    const page = readFileSync("src/app/admin/(app)/customers/page.tsx", "utf8");
    expect(page).toContain("word(`customercols.${c}`)");
    expect(page).toContain("loadWords()");
  });
});

describe("the staff-only sections on Settings > Wording", () => {
  it("are marked staff only, so the page says staff (not customers) see the change", () => {
    for (const k of ["status", "unitstatus", "orderscols", "calendar", "customercols"]) expect(WORD_SECTIONS[k].staff, k).toBe(true);
    for (const k of ["invoice", "receipt", "paylink", "taxexempt"]) expect(WORD_SECTIONS[k].staff, k).toBeFalsy();
    expect(readFileSync("src/app/admin/(app)/owner-settings/words/page.tsx", "utf8")).toContain('WORD_SECTIONS[section].staff ? "staff" : "customers"');
  });
});

describe("Search words on Settings > Wording", () => {
  it("start as before; the search bar and the Search page read them; {q} is guarded", async () => {
    const { word, checkWords } = await import("@/lib/customer-words");
    expect(WORD_SECTIONS.search.staff).toBe(true);
    expect(word("search.placeholder")).toBe("Search orders, customers, emails, voicemails and calls");
    expect(word("search.empty", { q: "bounce" })).toBe("Nothing found for “bounce”.");
    expect(checkWords("search.empty", "No results.")).toBeTruthy();
    const SearchBar = (await import("@/components/SearchBar")).default;
    expect(renderToStaticMarkup(SearchBar({ q: "" }))).toContain('placeholder="Search orders, customers, emails, voicemails and calls"');
    const page = readFileSync("src/app/admin/(app)/search/page.tsx", "utf8");
    for (const k of ["tooShort", "empty", "orders", "customers", "emails", "voicemails", "calls"]) expect(page).toContain(`word("search.${k}"`);
  });
});

describe("Dashboard words on Settings > Wording", () => {
  it("the period buttons and card titles start as before and the Dashboard reads them", async () => {
    const { word } = await import("@/lib/customer-words");
    expect(WORD_SECTIONS.dashboard.staff).toBe(true);
    expect(WORD_DEFS.filter((d) => d.section === "dashboard")).toHaveLength(10);
    expect(word("dashboard.month")).toBe("This month");
    expect(word("dashboard.fleet")).toBe("Fleet utilization");
    const page = readFileSync("src/app/admin/(app)/page.tsx", "utf8");
    for (const k of ["revenue", "orders", "fleet", "today", "revenueWeeks", "leaderboard", "upcoming"]) expect(page).toContain(`word("dashboard.${k}")`);
    expect(page).toContain("word(`dashboard.${r}`)");
    expect(page).not.toContain(">Booked revenue<");
  });
});

describe("Inbox words on Settings > Wording", () => {
  it("the snooze menu starts as before; a changed name shows; the client list gets them from the server page", async () => {
    const { snoozeMenu } = await import("@/lib/inbox-snooze-menu");
    expect(WORD_SECTIONS.inbox.staff).toBe(true);
    expect(snoozeMenu()).toEqual({ title: "Snooze until...", choices: [["later", "Later today"], ["tomorrow", "Tomorrow"], ["weekend", "This weekend (Sunday)"], ["nextweek", "Next week"]] });
    await saveSetting(WORD_KEY("inbox.snoozeWeekend") as never, "Sunday morning" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(snoozeMenu().choices[2]).toEqual(["weekend", "Sunday morning"]);
    const list = readFileSync("src/app/admin/(app)/inbox/MailList.tsx", "utf8");
    expect(list).not.toContain("customer-words");
    expect(list).toContain("snooze.choices.map");
    expect(readFileSync("src/app/admin/(app)/inbox/page.tsx", "utf8")).toContain("snooze={snoozeMenu()}");
    expect(readFileSync("src/app/admin/(app)/inbox/[id]/page.tsx", "utf8")).toContain("snooze.choices.map");
  });
});

describe("Task words on Settings > Wording", () => {
  it("the status and priority names start as before; a changed name shows; every screen that shows them loads the words", async () => {
    const { STATUS_LABEL: T, PRIORITY_LABEL: P } = await import("@/lib/tasks");
    expect(WORD_SECTIONS.tasks.staff).toBe(true);
    expect([T.todo, T.in_progress, T.done, P.low, P.normal, P.high]).toEqual(["To do", "In progress", "Done", "Low", "Normal", "High"]);
    await saveSetting(WORD_KEY("tasks.in_progress") as never, "Working on it" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(T.in_progress).toBe("Working on it");
    expect(T.nope).toBeUndefined();
    for (const f of ["src/components/MyTasksCard.tsx", "src/app/admin/tasks/page.tsx", "src/app/admin/tasks/[id]/page.tsx", "src/app/admin/tasks/print/page.tsx", "src/lib/tasks-reports.ts", "src/app/admin/deliveries/page.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("loadWords()");
  });
});

describe("Staff role names on Settings > Wording", () => {
  it("start as Owner, Secretary, Delivery; the Staff page and its form (a client screen) get them from the server page", async () => {
    const { word } = await import("@/lib/customer-words");
    expect(WORD_SECTIONS.roles.staff).toBe(true);
    expect(["owner", "secretary", "delivery"].map((r) => word(`roles.${r}`))).toEqual(["Owner", "Secretary", "Delivery"]);
    const form = readFileSync("src/app/admin/(app)/staff/SimpleStaff.tsx", "utf8");
    expect(form).not.toContain("customer-words");
    expect(form).toContain("{n.secretary}</option>");
    expect(form.match(/roleNames=\{roleNames\}/g)).toHaveLength(3);
    const page = readFileSync("src/app/admin/(app)/staff/page.tsx", "utf8");
    expect(page).toContain("roleNames={n}");
    expect(page).toContain('<th className="th">{n.owner}</th>');
  });
});

describe("Delivery stage names on Settings > Wording", () => {
  it("start as Abraham's six names; a changed name shows; the driver buttons (a client screen) get them from the page", async () => {
    const { STAGE_LABEL } = await import("@/lib/delivery-stages");
    expect(WORD_SECTIONS.stages.staff).toBe(true);
    const six = { booked: "Booked", out_for_delivery: "Out for delivery", delivered: "Delivered", out_for_pickup: "Out for pickup", picked_up: "Picked up", problem: "Problem reported" };
    expect(Object.fromEntries(Object.entries(STAGE_LABEL).slice(0, 6))).toEqual(six);
    // new plan WF-8-7: the five extra driver steps follow (used only with the Owner's switch on)
    expect(Object.keys(STAGE_LABEL).slice(6)).toEqual(["accepted", "loaded", "arrived", "returned", "inspected"]);
    await saveSetting(WORD_KEY("stage.out_for_delivery") as never, "On the way" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(STAGE_LABEL.out_for_delivery).toBe("On the way");
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("labels={{ ...STAGE_LABEL, ...driverButtonNames() }}");
    const btn = readFileSync("src/app/admin/deliveries/StopActions.tsx", "utf8");
    expect(btn).not.toContain("customer-words");
    expect(btn).toContain("labels?.out_for_delivery");
  });
});

describe("Call outcome names on Settings > Wording", () => {
  it("start as before; a changed name shows on the Call log, a customer's page and Search", async () => {
    const { callOutcomeName } = await import("@/lib/call-outcomes");
    expect(WORD_SECTIONS.outcomes.staff).toBe(true);
    expect(callOutcomeName("dropped")).toBe("Hung up · hold released");
    expect(callOutcomeName("some_new_thing")).toBe("some new thing");
    await saveSetting(WORD_KEY("outcome.browsing") as never, "Just listened" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(callOutcomeName("browsing")).toBe("Just listened");
    for (const f of ["src/app/admin/(app)/calls/page.tsx", "src/app/admin/(app)/customers/[id]/page.tsx", "src/app/admin/(app)/search/page.tsx"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).toContain("callOutcomeName(");
      expect(s, f).toContain("loadWords()");
    }
  });
});

describe("Bookkeeping tab names on Settings > Wording", () => {
  it("start as before (16 tabs); a changed name shows in the side menu and as the page title", async () => {
    const { bookTabNames } = await import("@/lib/bookkeeping-tab-names");
    const { BOOK_TABS } = await import("@/lib/bookkeeping-tabs");
    expect(WORD_SECTIONS.booktabs.staff).toBe(true);
    expect(bookTabNames()).toEqual(Object.fromEntries(BOOK_TABS));
    await saveSetting(WORD_KEY("booktab.bills") as never, "Bills to pay" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(bookTabNames().bills).toBe("Bills to pay");
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side).not.toContain("customer-words");
    expect(side).toContain("bookNames?.[tab]");
    for (const f of ["src/app/admin/(app)/layout.tsx", "src/app/admin/tasks/layout.tsx"]) expect(readFileSync(f, "utf8"), f).toContain("bookNames={await sidebarBookNames()}");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8")).toContain("bookTabNames()[tab]");
  });
});

describe("Driver screen buttons on Settings > Wording", () => {
  it("start as before (8 words); the driver buttons (a client screen) get them from the page", async () => {
    const { word } = await import("@/lib/customer-words");
    expect(WORD_SECTIONS.driverbuttons.staff).toBe(true);
    expect(WORD_DEFS.filter((d) => d.section === "driverbuttons")).toHaveLength(8);
    expect(word("driver.markDelivered")).toBe("Mark delivered");
    const btn = readFileSync("src/app/admin/deliveries/StopActions.tsx", "utf8");
    for (const k of ["call", "sendTemplate", "addPhoto", "markDelivered", "markPickedUp", "reportProblem", "problemHint", "sendToOffice"]) expect(btn).toContain(`labels?.${k}`);
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("...driverButtonNames()");
    expect(JSON.stringify((await import("@/lib/settings-not-editable")).NOT_EDITABLE_YET)).not.toContain("Mark delivered");
  });
});
