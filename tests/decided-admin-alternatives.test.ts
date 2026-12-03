import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Decided items, Admin section (Abraham, Dec 2, 2026): each decision stays as set, On and the default; each listed
 * alternative is a switchable option in Admin, default Off. A47 is tested in tests/names-last-first-alerts.test.ts.
 */
import { SETTING_DEFAULTS } from "@/lib/settings";
import { recordingAlertEmailOn } from "@/lib/recording-flags";
import { routeStartLabel } from "@/lib/storage-places";
import { configDef, validateConfig } from "@/lib/config-registry";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;

describe("A11: the recording-change alert", () => {
  it("emailed to the Owner by default (the decision); the alternative, email Off, leaves the Owner's banner only", () => {
    expect(D.recordingAlertEmailOn).toBe(true);
    expect(recordingAlertEmailOn(D)).toBe(true);
    expect(recordingAlertEmailOn({ recordingAlertEmailOn: false })).toBe(false);
    const src = readFileSync("src/lib/recording-flags.ts", "utf8");
    expect(src).toContain("if (touched.length && recordingAlertEmailOn(s)) await emailOwner(touched);");
    // the other alternative (alert only for the Owner) is how it already works: the banner shows to the Owner only
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain('staff.role === "owner" && <RecordingFlagsBanner choices />');
  });
});

describe("A47: names in alerts", () => {
  it("last name first by default (the decision); first name first is Off", () => {
    expect(D.alertNamesFirstFirst).toBe(false);
  });
});

describe("A32: cash in full on an automatically cancelled order", () => {
  it("revives it by default (the decision); Ask Before Reviving is Off (behavior tested in tests/audit-m1-m6.test.ts)", () => {
    expect(D.askBeforeRevive).toBe(false);
  });
});

describe("A43: route start time", () => {
  it("empty by default (nothing shown, as today); a time shows \"Route Starts at\" on Deliveries", () => {
    expect(D.routeStartTime).toBe("");
    expect(routeStartLabel(D)).toBeNull();
    expect(routeStartLabel({ routeStartTime: "09:00" })).toBe("9:00 AM");
    expect(routeStartLabel({ routeStartTime: "16:05" })).toBe("4:05 PM");
    expect(routeStartLabel({ routeStartTime: "9am" })).toBeNull();
    const def = configDef("routeStartTime")!;
    expect([validateConfig(def, "").ok, validateConfig(def, "09:00").ok, validateConfig(def, "25:00").ok]).toEqual([true, true, false]);
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("Route Starts at {startsAt}");
  });
});

describe("A34: alerts on orders from a number", () => {
  it("the shared number by default; the Owner's watch list is empty (Off) (behavior in tests/nov22-address-rules.test.ts)", async () => {
    expect(D.orderWatchNumbers).toBe("");
    const { watchedNumbers } = await import("@/lib/shared-phones");
    expect(watchedNumbers(D)).toEqual([]);
    expect(watchedNumbers({ orderWatchNumbers: "845-555-1234\nnot a number\n(845) 555-9999" })).toEqual(["+18455551234", "+18455559999"]);
  });
});

describe("A28: who uses Edit Order", () => {
  it("the Owner and the Secretary by default; Owner Only is Off; the save itself checks it too", () => {
    expect(D.editOrderOwnerOnly).toBe(false);
    expect(readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8")).toContain('if (session.role !== "owner" && editOwnerOnly(editSt)) return');
  });
});

describe("A22: duplicate customers", () => {
  it("Merge buttons by default; Suggest Only (Off) hides them and the merge itself refuses", () => {
    expect(D.duplicatesSuggestOnly).toBe(false);
    expect(readFileSync("src/app/admin/(app)/customers/duplicates/page.tsx", "utf8")).toMatch(/suggestOnly \? \(\s*<p className="mt-2 text-sm text-muted" data-suggest-only>/);
    expect(readFileSync("src/app/admin/(app)/customers/duplicates/actions.ts", "utf8")).toContain("Merging is turned off (All Settings, Customers: Duplicate Customers: Suggest Only). Nothing was changed.");
  });
});

describe("A18: New Booking's item list", () => {
  it("full by default (photo, Category - Item, price); Name Only and Short List are the alternatives", () => {
    expect(D.posPickerStyle).toBe("full");
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain('props.pickerStyle === "nameOnly" || props.pickerStyle === "list" ? p.name : itemDisplayName(c.name, p.name)');
    expect(form).toContain('props.showPhotos === false || props.pickerStyle === "list" ? null');
    expect(form).toContain('{props.pickerStyle !== "list" && <div className="text-sm text-muted">{money(p.priceCents)} · {p.quantity} owned</div>}');
    expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain('pickerStyle={(["full", "nameOnly", "list"] as const).find(');
  });
});

describe("A6: All Settings explanations", () => {
  it("short by default; the detailed view (Off) adds the setting's name and where it is read", () => {
    expect(D.configDetailedView).toBe(false);
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    expect(page).toContain("const detailed = live.configDetailedView === true;");
    expect(page).toMatch(/\{detailed && \(\s*<>\s*<div data-config-detail-name>/);
  });
});

describe("A3: All Settings for the Secretary", () => {
  it("the Owner's only by default; the switch (Off) lets the Secretary look, never change", () => {
    expect(D.configSecretaryReadOnly).toBe(false);
    const auth = readFileSync("src/lib/" + "auth.ts", "utf8");
    // looking is allowed; any button press (a server action) is sent away, whatever ticks the Secretary has
    expect(auth).toMatch(/if \(s\.role === "secretary" && at === "\/admin\/config" && \(await configSecretaryView\(\)\)\) \{\s*if \(!\(await isButtonPress\(\)\)\) return s;\s*redirect\(homeFor\(s\.role\)\);\s*\}/);
    expect(auth.indexOf("configSecretaryView())) {")).toBeLessThan(auth.indexOf('if (s.role !== "delivery" && (await sectionGate(s, true, at)) === true) {'));
    // only All Settings; the Secretary's menu link and the page's notice
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain('if (staff.role === "secretary" && (await (await import("@/lib/' + 'auth")).configSecretaryView())) extra.push("/admin/config");');
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('link(["/admin/config", Settings, "All Settings (View Only)", ["secretary"]])');
    expect(readFileSync("src/app/admin/(app)/config/page.tsx", "utf8")).toContain("View only: you can look at every setting here, but only the Owner can change them.");
    // every All Settings button goes through requireOwner("/admin/config")
    for (const f of ["actions.ts", "code-switch-actions.ts", "options-actions.ts"]) expect(readFileSync(`src/app/admin/(app)/config/${f}`, "utf8")).toContain('requireOwner("/admin/config")');
  });
});

describe("A2: settings history", () => {
  it("history with Undo and Reset by default; Compare with Now is Off; the word comparison", async () => {
    expect(D.configCompareOn).toBe(false);
    const { wordDiff } = await import("@/lib/word-diff");
    const parts = wordDiff("Thank you for calling Hup Up Attractions", "Thank you so much for calling Hup Up Attractions today");
    expect(parts.filter((p) => p.kind === "added").map((p) => p.text.trim())).toEqual(["so much", "today"]);
    expect(parts.filter((p) => p.kind === "removed")).toEqual([]);
    expect(parts.map((p) => p.text).join("").replace(/so much |\s*today/g, "")).toBe("Thank you for calling Hup Up Attractions");
    expect(wordDiff("a b c", "a c").filter((p) => p.kind === "removed").map((p) => p.text.trim())).toEqual(["b"]);
    expect(readFileSync("src/app/admin/(app)/config/page.tsx", "utf8")).toContain("{compareOn && d.type !== \"bool\" && JSON.stringify(unwrap(v.value)) !== JSON.stringify(live[d.key]) && (");
  });
});

describe("A4: the switch style", () => {
  it("the two-button pill by default (the decision); the sliding switch is one global setting; choices stay pills", async () => {
    expect(D.switchStyle).toBe("pill");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: Segmented, SwitchStyleProvider } = await import("@/components/Segmented");
    const html = (style: "pill" | "toggle", p: Parameters<typeof Segmented>[0]) => renderToStaticMarkup(createElement(SwitchStyleProvider, { value: style, children: createElement(Segmented, p) }));
    expect(html("pill", { name: "x", defaultOn: true })).toContain('role="radiogroup"');
    const t = html("toggle", { name: "x", defaultOn: true, ariaLabel: "Thursday to Sunday" });
    expect(t).toMatch(/role="switch" aria-checked="true" aria-label="Thursday to Sunday"/);
    expect(t).toContain('<input type="hidden" name="x" value="on"/>');
    expect(t).toContain(">On</span>");
    const off = html("toggle", { name: "x", defaultOn: false });
    expect(off).not.toContain('name="x"');
    expect(off).toContain(">Off</span>");
    // a two-way choice keeps the pill
    expect(html("toggle", { name: "via", labels: ["Email", "Text"] })).toContain('role="radiogroup"');
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain("<SwitchStyleProvider value={switchStyle}>");
  });
});

describe("A5: saving", () => {
  it("each change saves at once by default (the decision); the Save button mode (Off) holds Directory sheet changes until Save Changes", () => {
    expect(D.explicitSave).toBe(false);
    const sheet = readFileSync("src/app/admin/(app)/customers/directory/DirectorySheet.tsx", "utf8");
    expect(sheet).toContain("if (explicitSave) return hold(before, changed), true;");
    expect(sheet).toContain("if (explicitSave) return hold(row, cells), true;");
    expect(sheet).toContain("Save Changes ({heldCount})");
    expect(sheet).toContain("Discard Changes");
    // a failed save keeps the change waiting; leaving the page with waiting changes asks first
    expect(sheet).toContain("The marked changes are still waiting.");
    expect(sheet).toContain('window.addEventListener("beforeunload", warn);');
    expect(readFileSync("src/app/admin/(app)/customers/directory/page.tsx", "utf8")).toContain(".explicitSave === true} />");
  });
});

describe("A12: the side menu", () => {
  it("the decided order by default; the Owner's order and per-role hiding are empty (Off)", async () => {
    expect([D.menuOrder, D.menuHideSecretary, D.menuHideDelivery]).toEqual(["", "", ""]);
    const { arrangeNav, parseHidden } = await import("@/lib/nav-arrange");
    const { NAV_GROUPS } = await import("@/components/Sidebar");
    const lab = (i: (typeof NAV_GROUPS)[number]["items"][number]) => i[2];
    const titles = (g: { title: string | null }[]) => g.map((x) => x.title);
    // empty: exactly the decided menu
    expect(arrangeNav(NAV_GROUPS, lab, "")).toEqual(NAV_GROUPS);
    // Staff first (Dashboard stays on top), then the rest in today's order; items listed first inside their group
    const a = arrangeNav(NAV_GROUPS, lab, "staff\nInbox: SMS, Email\nNo Such Group");
    expect(titles(a).slice(0, 3)).toEqual([null, "Staff", "Inbox"]);
    expect(titles(a).slice(3)).toEqual(titles(NAV_GROUPS).filter((t) => t !== null && t !== "Staff" && t !== "Inbox"));
    expect(a[2].items.map(lab)).toEqual(["SMS", "Email"]);
    // hiding: the entry goes, an emptied group goes
    const h = arrangeNav(NAV_GROUPS, lab, "", parseHidden("search, Email,sms"));
    expect(h.flatMap((g) => g.items.map(lab))).not.toContain("Search");
    expect(titles(h)).not.toContain("Inbox");
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain("extra={extra} menu={menu}");
    const def = configDef("menuOrder")!;
    expect([validateConfig(def, "Staff").ok, validateConfig(def, "<b>").ok]).toEqual([true, false]);
  });
});

describe("A13: Dashboard layouts", () => {
  it("one shared Cards Shown by default (the decision); per-user layouts (Off) keep each person's own", async () => {
    expect(D.dashboardPerUser).toBe(false);
    const { cardsFor } = await import("@/lib/dashboard-cards");
    const st = { dashboardCardsOff: "inbox", dashboardCardsOptIn: "", dashboardCardsByUser: JSON.stringify({ 7: { off: "calls", optIn: "moneyProblems" } }) };
    // Off: everyone sees the shared choice, whatever was saved per person
    expect(cardsFor(st, 7)).toEqual({ off: "inbox", optIn: "", own: false });
    // On: their own, or the shared one until they save theirs
    expect(cardsFor({ ...st, dashboardPerUser: true }, 7)).toEqual({ off: "calls", optIn: "moneyProblems", own: true });
    expect(cardsFor({ ...st, dashboardPerUser: true }, 8)).toEqual({ off: "inbox", optIn: "", own: false });
    expect(cardsFor({ ...st, dashboardPerUser: true, dashboardCardsByUser: "not json" }, 7).own).toBe(false);
    const act = readFileSync("src/app/admin/(app)/dashboard-cards-actions.ts", "utf8");
    expect(act).toContain("const own = dashboardPerUser(st) ? await myDashboardSaver() : null;");
    expect(act).toContain('const who = own ?? (await requireOwner("/admin"));');
    // per-user saving: only someone who may open the Dashboard (the Owner, or with the Dashboard ticked)
    expect(act).toContain("return sec && mine?.includes(sec) ? s : null;");
  });
});

describe("every decided-item option is on All Settings", () => {
  it("each new setting has an All Settings field (a setting named for the Secretary is not taken for a secret)", () => {
    const keys = ["recordingAlertEmailOn", "alertNamesFirstFirst", "askBeforeRevive", "routeStartTime", "orderWatchNumbers", "bookingsRangeOn", "editOrderOwnerOnly", "duplicatesSuggestOnly", "directoryFuzzyOn", "posPickerStyle", "configDetailedView", "configSecretaryReadOnly", "hallsListOn", "configCompareOn", "guardConfirmMode", "infoTextMode", "switchStyle", "explicitSave", "menuOrder", "menuHideSecretary", "menuHideDelivery", "dashboardPerUser"];
    expect(keys.filter((k) => configDef(k)?.mode !== "edit")).toEqual([]);
  });
});

describe("A17: the New Booking calendar", () => {
  it("week rows and no past days by default (the decision); whole months and the Owner's past day (logged) are Off", async () => {
    expect([D.calendarMonthView, D.ownerPastDayBooking]).toEqual([false, false]);
    const { pastDateRefusal, pastOkFor } = await import("@/lib/past-booking");
    const on = { ownerPastDayBooking: true };
    expect(pastDateRefusal("2026-12-01", "2026-12-03", "owner", {})).toBe("That date is in the past.");
    expect(pastDateRefusal("2026-12-01", "2026-12-03", "owner", on)).toBeNull();
    expect(pastDateRefusal("2026-12-01", "2026-12-03", "secretary", on)).toBe("That date is in the past.");
    expect(pastDateRefusal("2026-09-01", "2026-12-03", "owner", on)).toBe("That date is more than 60 days in the past.");
    expect(pastDateRefusal("2026-12-03", "2026-12-03", "secretary", {})).toBeNull();
    expect([pastOkFor("owner", on), pastOkFor("delivery", on), pastOkFor("owner", {})]).toEqual([true, false, false]);
    const act = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    expect(act).toContain("if (pastNo) return { ok: false, message: pastNo };");
    expect(act).toContain('action: "order.past_day_booking"');
    const cal = readFileSync("src/app/admin/(app)/pos/MonthCalendar.tsx", "utf8");
    expect(cal).toContain("const off = (d.closed && !d.mutze) || (past && !pastOk);");
    expect(cal).toContain("const weeksShown = monthView ? 6 : WEEKS_SHOWN;");
    const { gridStart } = await import("@/app/admin/(app)/pos/MonthCalendar");
    expect(gridStart("2026-12")).toBe("2026-11-29");
  });
});

describe("A19: the calculator's Quote tab", () => {
  it("read only by default (the decision); emailing it (Off) needs the switch and the approved words", async () => {
    expect([D.quoteSendOn, D.quoteSubjectDraft, D.quoteWordsDraft, D.quoteWordsApproved]).toEqual([false, "", "", false]);
    const q = await import("@/lib/quote-send");
    expect(q.quoteSendRefusal(D)).toContain("Sending quotes is off");
    const draft = { quoteSendOn: true, quoteSubjectDraft: "Subject", quoteWordsDraft: "Words" };
    expect(q.quoteSendRefusal(draft)).toContain("still a draft");
    expect(q.quoteSendRefusal({ ...draft, quoteWordsApproved: true })).toBeNull();
    expect(q.quoteSendRefusal({ ...draft, quoteSubjectDraft: " ", quoteWordsApproved: true })).toContain("still a draft");
    const lines = [{ key: "i:1", name: "Castle", unitCents: 25000, qty: 2, taxable: true }, { key: "c:1", name: "Extra", unitCents: 1000, qty: 1, taxable: false, custom: true }];
    expect(q.quoteEmailBody("Words", lines, "8.125", false)).toBe("Words\n\n2 x Castle: $500.00\n1 x Extra: $10.00\n\nSubtotal: $510.00\nSales tax (8.125%): $40.63\nTotal: $550.63");
    expect(q.quoteEmailBody("Words", lines, "8.125", true)).toBe("Words\n\n2 x Castle: $500.00\n1 x Extra: $10.00\n\nTotal: $510.00");
    const act = readFileSync("src/app/admin/(app)/quote-send-actions.ts", "utf8");
    // checked on the server, priced again from the catalog, logged
    expect(act).toContain("const no = qs.quoteSendRefusal(st);");
    expect(act).toContain("if (it) lines.push({ key: l.key, name: it.name, unitCents: it.priceCents, qty, taxable: true });");
    expect(act).toContain('action: "quote.emailed"');
    expect(readFileSync("src/components/QuoteCalc.tsx", "utf8")).toContain("{cat.sendOn && lines.length > 0 && (");
  });
});
