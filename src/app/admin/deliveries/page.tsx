import CalculatorButton from "@/components/Calculator";
import MyTeamBox from "./MyTeamBox";
import { PROBLEM_KINDS } from "@/lib/problem-kinds";
import { PHOTO_TYPES as PHOTO_TYPE_LABEL } from "@/lib/delivery-photos";
import { driverNotes, toDeliver } from "@/lib/delivery-stops";
import Link from "next/link";
import { isValidISO } from "@/lib/dates";
import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { Clock, MapPin, Navigation, Route, Warehouse } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import StaffGreeting from "@/components/StaffGreeting";
import MyTasksCard from "@/components/MyTasksCard";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { orderNumber } from "@/lib/orders";
import { getSettings } from "@/lib/settings";
import { dayRunLinks, firstLeg, nextLeg, type NextLeg, type RouteStop } from "@/lib/delivery-route";
import { Badge, PageHeader } from "@/components/staff/ui";
import PrintButton from "@/components/staff/PrintButton";
import { logoutAction } from "../login/actions";
import { moveStopAction } from "./actions";
import { formatPhone } from "@/lib/phone";
import StopActions from "./StopActions";
import ReturnChecklist from "./ReturnChecklist";
import CleanMark from "./CleanMark";
import { decideFreeTextAction } from "./actions";
import SignaturePad from "./SignaturePad";
import CertificateMissing from "@/components/CertificateMissing";
import DualDate from "@/components/DualDate";
import { dualDateTime } from "@/lib/dual-date";
import { rentalTimes } from "@/lib/rental-days";
import { driverOf, isMyStop } from "@/lib/drivers";
import { EXTRA_STAGES, STAGE_LABEL, stagesFor } from "@/lib/delivery-stages";

export const dynamic = "force-dynamic";
// Main proof CR-B102 / CR-B140 (driverAppInstallOn, Off = no manifest link, as today): drivers can save Deliveries to the home screen
export async function generateMetadata() {
  const { driverAppInstallOn, DRIVER_MANIFEST_PATH } = await import("@/lib/driver-app");
  const on = driverAppInstallOn((await getSettings()) as unknown as Record<string, unknown>);
  return { title: "Deliveries · Hup Up Attractions", robots: { index: false }, ...(on ? { manifest: DRIVER_MANIFEST_PATH } : {}) };
}

/**
 * Delivery day timeline. Delivery staff see stops (customer, phone, address, items, notes) but no prices.
 * Delivery stops are paid orders out that day; pickup stops are orders coming back that day.
 */
import { word } from "@/lib/customer-words";
import { surfaceStopLine } from "@/lib/surface-rules";
import MileageEntry from "./MileageEntry";
/** The driver buttons in the Owner's words (Settings > Wording, Driver screen buttons). */
const driverButtonNames = () => Object.fromEntries(["call", "sendTemplate", "addPhoto", "markDelivered", "markPickedUp", "reportProblem", "problemHint", "sendToOffice"].map((k) => [k, word(`driver.${k}`)]));

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<{ d?: string; from?: string; tm?: string; tms?: string; tc?: string; tcs?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the task names in the Owner's words (Settings > Wording)
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  // decided item A42 (Off): drivers' own messages, sent after the Owner's OK
  const ftLib = await import("@/lib/delivery-free-text");
  const freeTextOn = ftLib.deliveryFreeTextOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const photoTypesOn = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).photoTypesOn === true; // new plan CR-12-9
  const problemTypesOn = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).problemTypesOn === true; // new plan CR-2-9
  // delivery idea #7 (driverMileageMode, off = hidden): the person's own trip miles into the Books mileage log
  const mileage = await (async () => {
    const dm = await import("@/lib/driver-mileage");
    const r = dm.driverMileageRules((await getSettings()) as unknown as Record<string, unknown>);
    if (r.mode === "off") return null;
    const today = (await import("@/lib/dates")).todayISO();
    const days = Array.from({ length: r.days + 1 }, (_, i) => new Date(Date.parse(`${today}T12:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));
    return { mode: r.mode, vehicles: r.vehicles, days, today, logged: await dm.milesLogged(staff.name ?? null, today) };
  })();
  // delivery idea #5 (runningLateButton, empty = Off): the one-tap Running Late button and its minute choices
  const runningLate = (await (await import("@/lib/running-late")).runningLateButton((await getSettings()) as unknown as Record<string, unknown>, staff.role)) ?? undefined;
  const freeWaiting = freeTextOn && staff.role === "owner" ? await ftLib.waitingFreeTexts() : [];
  const sp = await searchParams;
  // A real date only (Deliveries bug 2, Nov 24, 2026: 2026-13-45 used to crash the page); anything else is today
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): from midnight until the cut-off on a Sunday the
  // drivers' "today" is still the Saturday, so a 12:15 AM Mutze Shabbos delivery is on the list they have open
  const { mutzeTimeLabel, staffDeliveryDay, staffTimeSortKey, staffToday } = await import("@/lib/mutze-night");
  const cutoff = (await getSettings()).mutzeNightCutoff;
  // item 44 (Dec 2, 2026): stages the Owner turned off (Settings > Statuses) hide their buttons
  const moreStages = ((await getSettings()) as unknown as Record<string, unknown>).moreDriverStagesOn === true; // new plan WF-8-7
  const stagesOff = (await import("@/lib/status-lists")).statusList("stage", (await getSettings()) as unknown as Record<string, unknown>).filter((e) => !e.on).map((e) => e.id);
  const { window: DELIVERY_WINDOW, pickupBy: PICKUP_BY } = rentalTimes((await getSettings()) as unknown as Record<string, unknown>); // item 42
  const day = sp.d && isValidISO(sp.d) ? sp.d : staffToday(new Date(), cutoff);
  const nextDay = addDays(day, 1);
  const rows = await db
    .select()
    .from(schema.orders)
    // Admin deep audit (Dec 1, 2026): also a booking partly paid and waiting for the rest (toDeliver), never an unpaid hold
    .where(and(or(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "PICKED_UP"]), and(eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.paidCents, 0), isNull(schema.orders.holdExpiresAt))), or(eq(schema.orders.eventDate, day), eq(schema.orders.eventDate, nextDay), eq(schema.orders.pickupDate, day))))
    .then((all) => all.filter((o) => o.pickupDate === day || staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day));
  const ids = rows.map((r) => r.id);
  const items = ids.length
    ? await db
        .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty, name: schema.products.name, details: schema.products.details, categoryId: schema.products.categoryId })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(inArray(schema.orderItems.orderId, ids))
    : [];
  const stages = await stagesFor(ids);
  // new plan CR-12-7 (returnChecklistOn, Off): each pickup's units for the return checklist, and the last one saved
  const RC = await import("@/lib/return-checklist");
  const returnChecklist = new Map<number, { units: Awaited<ReturnType<typeof RC.unitsOnOrder>>; saved: Record<string, string> | null }>();
  if (RC.returnChecklistOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>))
    for (const o of rows.filter((x) => x.pickupDate === day)) {
      const units = await RC.unitsOnOrder(o.id);
      if (units.length) returnChecklist.set(o.id, { units, saved: await RC.lastReturnCheck(o.id) });
    }
  // Admin idea #4 (driverCleanMarkOn, Off): each pickup's units for the driver's Mark Cleaned, with the item's steps
  const cleanMarks = new Map<number, { unitId: number; code: string; productName: string; steps: string[] }[]>();
  {
    const stc = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (stc.driverCleanMarkOn === true) {
      const { checklistFor } = await import("@/lib/care-checklist-parse");
      for (const o of rows.filter((x) => x.pickupDate === day)) {
        const units = await RC.unitsOnOrder(o.id);
        if (!units.length) continue;
        const pids = new Map((await db.select({ id: schema.equipmentUnits.id, productId: schema.equipmentUnits.productId }).from(schema.equipmentUnits).where(inArray(schema.equipmentUnits.id, units.map((u) => u.unitId)))).map((r) => [r.id, r.productId]));
        cleanMarks.set(o.id, units.map((u) => ({ unitId: u.unitId, code: u.code, productName: u.productName, steps: checklistFor(stc, pids.get(u.unitId) ?? 0) })));
      }
    }
  }
  const driverList = await (await import("@/lib/message-templates")).driverChoices(); // new plan item 33 (Dec 2, 2026)
  // Address check (Abraham, Nov 27, 2026): red "Address not confirmed yet" (or the problem) on the stop
  const addrMarks = await (await import("@/lib/address-checks")).addressMarks(ids);
  const photos = ids.length ? await db.select({ id: schema.deliveryPhotos.id, orderId: schema.deliveryPhotos.orderId, stop: schema.deliveryPhotos.stop, photoType: schema.deliveryPhotos.photoType }).from(schema.deliveryPhotos).where(inArray(schema.deliveryPhotos.orderId, ids)) : [];
  // Recorded delivery notes (decision 13 part 3, Nov 30, 2026, 10:44 PM ET): the caller's words on the stop; the audio
  // for office staff (a Delivery login cannot open voicemail audio)
  const { deliveryInstructionsFor } = await import("@/lib/voicemail");
  const notesBy = new Map<number, Awaited<ReturnType<typeof deliveryInstructionsFor>>>();
  for (const id of ids) {
    const n = await deliveryInstructionsFor(id, staff).catch(() => []);
    if (n.length) notesBy.set(id, n);
  }
  // deep check A-06 (Dec 3, 2026): the name of whoever has the stop, also a Secretary or custom role who drives
  const driverNames = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((d) => [d.id, d.name]));
  // Deep check A-17: units on these orders whose inspection is due (only when the Owner turned Care reminders on)
  const careDue = new Map<number, string[]>();
  {
    const care = await import("@/lib/unit-care");
    const rules = await care.loadCareRules();
    if (rules.on && ids.length) {
      const ub = await db.selectDistinct({ orderId: schema.unitBookings.orderId, id: schema.equipmentUnits.id, code: schema.equipmentUnits.code, createdAt: schema.equipmentUnits.createdAt }).from(schema.unitBookings).innerJoin(schema.equipmentUnits, eq(schema.equipmentUnits.id, schema.unitBookings.unitId)).where(and(inArray(schema.unitBookings.orderId, ids), eq(schema.unitBookings.day, day)));
      const st = await care.careStates([...new Map(ub.map((u) => [u.id, { id: u.id, createdAt: u.createdAt }])).values()], rules).catch(() => new Map());
      for (const u of ub) if (st.get(u.id)?.due) careDue.set(u.orderId, [...(careDue.get(u.orderId) ?? []), u.code]);
    }
  }
  // Deep check A-19: the customer signature box on delivery stops (off by default; only with approved words)
  const sigLib = await import("@/lib/delivery-signature");
  const sigSt = (await getSettings()) as unknown as Record<string, unknown>;
  const sigWords = sigLib.signatureMode(sigSt) !== "off" ? sigLib.signatureWords(sigSt) : null;
  const signedIds = new Set<number>();
  if (sigWords) for (const id of ids) if (await sigLib.hasSignature(id)) signedIds.add(id);
  const custIds = rows.map((r) => r.customerId).filter((x): x is number => Boolean(x));
  const customers = custIds.length ? await db.select().from(schema.customers).where(inArray(schema.customers.id, custIds)) : [];
  // New plan WF-8-2/8-6 (audit, Dec 3): while vehiclesOn is on, a helper also sees the stops they help on (read only)
  const crewOn = ((await getSettings()) as unknown as Record<string, unknown>).vehiclesOn === true;
  const helperOf = (o: (typeof rows)[number], stop: "delivery" | "pickup") => (stop === "delivery" ? o.deliveryHelperId : o.pickupHelperId);
  const helperOnly = (o: (typeof rows)[number], stop: "delivery" | "pickup") => staff.role === "delivery" && !isMyStop(o, stop, staff.userId) && crewOn && staff.userId !== null && helperOf(o, stop) === staff.userId;
  const stopsByTime = rows
    .flatMap((o) => {
      const out = [];
      if (staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day) out.push({ o, stop: "delivery" as const, done: !toDeliver(o) });
      if (o.pickupDate === day) out.push({ o, stop: "pickup" as const, done: o.status === "PICKED_UP" });
      return out;
    })
    // A Delivery login sees only the stops assigned to it (checked here on the server, not in the browser)
    .filter(({ o, stop }) => staff.role !== "delivery" || isMyStop(o, stop, staff.userId) || helperOnly(o, stop))
    // Pickups first (Abraham, Nov 24, 2026: out the door by 9:00 AM), so a unit picked up in the morning is back before
    // it goes out again the same day; then the deliveries by time
    // by clock time (as text, 10:00 AM came before 9:00 AM); an after-midnight Mutze Shabbos time is the Saturday's last run
    .sort((a, b) => (a.stop === b.stop ? 0 : a.stop === "pickup" ? -1 : 1) || (a.stop === "delivery" ? staffTimeSortKey(a.o.eventDate, a.o.deliveryTime, cutoff) - staffTimeSortKey(b.o.eventDate, b.o.deliveryTime, cutoff) : 0) || (a.o.deliveryTime || "99").localeCompare(b.o.deliveryTime || "99"));

  // New plan WF-8-5: the order set by hand on this page, per day (only while stopOrderOn is on; Off = by time, as today)
  const so = await import("@/lib/stop-order");
  const soSt = (await getSettings()) as unknown as Record<string, unknown>;
  const orderOn = so.stopOrderOn(soSt);
  const stopKey = (x: { o: { id: number }; stop: string }) => `${x.o.id}-${x.stop}`;
  // New plan WF-8-3: with event details on, deliveries that have an Arrive From time go in that order (pickups stay first)
  const evOn = (await import("@/lib/event-details")).eventDetailsOn(soSt);
  const byWindow = evOn ? (await import("@/lib/event-details")).sortByWindow(stopsByTime) : stopsByTime;
  const stops = orderOn ? so.applyStopOrder(byWindow, stopKey, so.parseStopOrder(soSt.deliveryStopOrder)[day]) : byWindow;
  const canMove = orderOn && (staff.role === "owner" || staff.role === "secretary");
  // New plan WF-5-13..16: equipment details on the stop (staff only; only while equipmentDetailsOn is on)
  const idm = await import("@/lib/equipment-details");
  const detailsOn = idm.equipmentDetailsOn(soSt);
  const evm = await import("@/lib/event-details");
  const eventOn = evm.eventDetailsOn(soSt);
  const catNames = new Map(detailsOn ? (await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories)).map((c) => [c.id, c.name]) : []);
  const shownKeys = stops.map(stopKey).join(",");
  // New plan WF-8-4: the packing list adds up the items of the stops shown (a driver sees only their own stops)
  const packingOn = ((await getSettings()) as unknown as Record<string, unknown>).packingListOn === true;
  const pl = await import("@/lib/packing-list");
  // Main proof 3 (packingListPartsOn, Off = the same list; also WF-119): each item's accessories and a package's
  // contents, staff only. (Free extras that are never charged are Admin's pullOnlyOn, on the pull sheet.)
  const packing = packingOn ? pl.packingTotals(stops, await pl.withHiddenParts(items)) : { out: [], back: [] };

  // Navigation (free Google Maps / Waze links): stops in the order shown, then back to stock
  // Deep check A-34: with two or more storage places, the route starts from the chosen one (else the stock address, as today)
  const places = await import("@/lib/storage-places");
  const placeSt = (await getSettings()) as unknown as Record<string, unknown>;
  const start = places.routeStart(placeSt, sp.from);
  const placeList = places.placesOn(placeSt) ? places.parsePlaces(placeSt.storagePlaces) : [];
  const stockAddress = start.address;
  const startsAt = places.routeStartLabel(placeSt); // decided item A43 (empty = not shown)
  // Deep check A-31: staff schedules (off by default): "Off This Day" beside a driver who is off
  const sched = await import("@/lib/staff-schedules");
  const schedList = sched.schedulesOn(placeSt) ? sched.parseSchedules(placeSt.staffSchedules) : null;
  const route: RouteStop[] = stops.map(({ o, stop, done }) => ({
    key: `${o.id}-${stop}`,
    address: o.deliveryAddress,
    label: `${stop === "delivery" ? "Drop off" : "Pick up"} · ${customers.find((x) => x.id === o.customerId)?.name || "Customer"}`,
    done,
  }));
  const run = dayRunLinks(route, stockAddress);
  const first = firstLeg(route);
  const noAddress = route.filter((r) => !r.address?.trim()).length;

  return (
    <div className="min-h-screen bg-bg">
      <header className="no-print flex items-center justify-between gap-3 bg-navy px-4 py-3 text-white">
        <div className="font-display text-lg font-extrabold tracking-tight">
          Hup Up <span className="text-sun">Attractions</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {/* Plain calculator (Abraham, Dec 1, 2026, 4:07 PM ET): the Delivery screen too */}
          <CalculatorButton bar />
          <span className="hidden text-white/80 sm:inline">
            {staff.name} · <span className="capitalize">{staff.role}</span>
          </span>
          {staff.role !== "delivery" && (
            <Link href="/admin/orders" className="font-semibold text-sky hover:underline">
              Back to Admin
            </Link>
          )}
          <Link href="/admin/tasks" className="font-semibold text-sky hover:underline">
            Tasks
          </Link>
          <Link href="/admin/driver-guide" className="font-semibold text-sky hover:underline">
            Driver Guide
          </Link>
          <Link href="/admin/report-problem" className="font-semibold text-sky hover:underline">
            Report a Problem
          </Link>
          <form action={logoutAction}>
            <button className="font-semibold text-white/80 hover:text-white">Sign Out</button>
          </form>
        </div>
      </header>
      <main className="w-full px-4 py-6">
        {staff.role === "delivery" && <StaffGreeting staff={staff} as="p" className="mb-3 text-xl font-black sm:text-2xl" />}
        <PageHeader
          title="Deliveries"
          subtitle={<DualDate yi iso={day} className="text-lg font-extrabold text-navy" />}
          actions={
            <>
              <Link className="btn-ghost" href={`/admin/deliveries?d=${addDays(day, -1)}`}>← Previous Day</Link>
              <Link className="btn-ghost" href={`/admin/deliveries?d=${addDays(day, 1)}`}>Next Day →</Link>
              <PrintButton label="Print Schedule" />
            </>
          }
        />
        {startsAt && <p className="mb-3 text-base font-bold text-navy" data-route-start>Route Starts at {startsAt}</p>}
        <MyTasksCard staff={staff} />
        {/* new plan CR-2-9 + EA-12 (problemTypesOn, Off): problems the drivers reported (office only; injury words Owner only) */}
        {problemTypesOn && staff.role !== "delivery" && (await (async () => {
          const PK = await import("@/lib/problem-kinds");
          const list = await PK.openProblems(staff.role).catch(() => []);
          if (!list.length) return null;
          return (
            <section className="card mb-5 p-4" data-open-problems aria-label="Problems reported">
              <h2 className="text-lg font-extrabold">Problems Reported ({list.length})</h2>
              <p className="text-sm text-muted">Stops whose last update is a problem, from the last 7 days. Nothing is charged by itself; any charge is your choice on the order.</p>
              <ul className="mt-2 space-y-1 text-sm">
                {list.map((p) => (
                  <li key={`${p.orderId}-${p.stop}`} data-open-problem={p.kind ?? "other"}>
                    <a className="font-semibold underline" href={`/admin/orders/${p.orderId}`}>Order number {orderNumber(p.orderId)}</a> · {p.stop === "delivery" ? "delivery" : "pickup"} · {dualDateTime(p.at)}
                    {" · "}
                    {p.note ?? "Injury report (the Owner sees the details)"}
                  </li>
                ))}
              </ul>
            </section>
          );
        })())}
        {/* decided item A42 (Off): drivers' own messages waiting for the Owner's OK */}
        {staff.role === "owner" && freeWaiting.length > 0 && (
          <section className="card mb-5 p-4" data-free-text-waiting aria-label="Messages waiting for your OK">
            <h2 className="text-lg font-extrabold">Messages Waiting for Your OK ({freeWaiting.length})</h2>
            <ul className="mt-2 space-y-3 text-sm">
              {freeWaiting.map((r) => (
                <li key={r.id} className="rounded-lg border border-line p-3" data-free-text-request={r.id}>
                  <p className="text-muted">{r.by} · Order number <Link className="font-semibold underline" href={`/admin/orders/${r.orderId}`}>{orderNumber(r.orderId)}</Link></p>
                  <p className="mt-1 whitespace-pre-wrap font-semibold">{r.text}</p>
                  <form action={decideFreeTextAction} className="mt-2 flex gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <button className="btn-dark" name="decision" value="send">Approve and Send</button>
                    <button className="btn-ghost" name="decision" value="decline">Decline</button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}
        {/* New plan A615 A619 A627 A630 (Dec 3, 2026): the worker's own requests box; nothing while every switch is Off */}
        {staff.role !== "delivery" && (await import("@/lib/staff-extras")).anyStaffExtrasOn((await getSettings()) as unknown as Record<string, unknown>) && (
          <p className="no-print mb-3 text-sm" data-team-link><a className="font-semibold text-navy underline" href="/admin/team">Open the Team Page (Requests, Safety, Surveys, Reports)</a></p>
        )}
        {/* New plan A620 A624 A625 A626 (each Off by default): links to the Time Clock and the Owner's Pay Sheets */}
        {staff.role !== "delivery" && ((await getSettings()) as unknown as Record<string, unknown>).timeClockOn === true && <p className="no-print mb-3 text-sm" data-time-clock-link><a className="font-semibold text-navy underline" href="/admin/time-clock">Open the Time Clock</a></p>}
        {staff.role === "owner" && (await import("@/lib/worker-time-pay")).anyPaySheetOn((await getSettings()) as unknown as Record<string, unknown>) && <p className="no-print mb-3 text-sm" data-pay-sheets-link><a className="font-semibold text-navy underline" href="/admin/pay-sheets">Open the Pay Sheets</a></p>}
        {/* New plan A620 (timeClockOn, Off): the worker's own time clock; nothing while Off */}
        {((await getSettings()) as unknown as Record<string, unknown>).timeClockOn === true && (await (async () => {
          const TimeClockBox = (await import("@/components/staff/TimeClockBox")).default;
          return <TimeClockBox userId={staff.userId ?? null} msg={(await import("@/lib/url-message")).trustedMsg(sp.tc, sp.tcs)} />;
        })())}
        <MyTeamBox st={(await getSettings()) as unknown as Record<string, unknown>} userId={staff.userId ?? null} rows={rows} day={day} sp={sp} />
        {/* New plan pull sheet (Dec 3, 2026): a link to the Pull Sheet for this day, while pullSheetOn is on (Off = none) */}
        {staff.role !== "delivery" && ((await getSettings()) as unknown as Record<string, unknown>).pullSheetOn === true && (
          <p className="no-print mb-3 text-sm" data-pull-sheet-link><a className="font-semibold text-navy underline" href={`/admin/pull-sheet?d=${day}`}>Open the Pull Sheet for This Day</a></p>
        )}
        {/* New plan routing (Dec 3, 2026): a link to the Route Planner while routePlannerOn is on (Off = none) */}
        {staff.role !== "delivery" && ((await getSettings()) as unknown as Record<string, unknown>).routePlannerOn === true && <p className="no-print mb-3 text-sm" data-route-planner-link><a className="font-semibold text-navy underline" href={`/admin/route-planner?d=${day}`}>Open the Route Planner for This Day</a></p>}
        {/* New plan scanning (Dec 3, 2026): a link to Scan while scanOn is on (Off = none) */}
        {((await getSettings()) as unknown as Record<string, unknown>).scanOn === true && <p className="no-print mb-3 text-sm" data-scan-link><a className="font-semibold text-navy underline" href="/admin/scan">Scan to Load or Return</a></p>}
        {/* New plan WF-8-4 / WF-10-1 (Website-First p.8, Dec 3, 2026): the day's packing list, while the switch is on */}
        {mileage && <MileageEntry {...mileage} />}
        {packingOn && packing.out.length + packing.back.length > 0 && (
          <section className="card mb-5 p-4" data-packing-list aria-label="Packing list">
            <h2 className="text-lg font-extrabold">Packing List</h2>
            {packing.out.length > 0 && (
              <>
                <p className="mt-2 text-sm font-bold">Going Out ({packing.out.reduce((a, r) => a + r.qty, 0)})</p>
                <ul className="text-sm" data-packing-out>{packing.out.map((r) => <li key={r.name}><span aria-hidden className="mr-1 inline-block h-3 w-3 border border-current align-middle" /> {r.qty} × {r.name}</li>)}</ul>
              </>
            )}
            {packing.back.length > 0 && (
              <>
                <p className="mt-2 text-sm font-bold">Coming Back ({packing.back.reduce((a, r) => a + r.qty, 0)})</p>
                <ul className="text-sm" data-packing-back>{packing.back.map((r) => <li key={r.name}><span aria-hidden className="mr-1 inline-block h-3 w-3 border border-current align-middle" /> {r.qty} × {r.name}</li>)}</ul>
              </>
            )}
          </section>
        )}
        {!stops.length && <p className="card p-6 text-muted">{staff.role === "delivery" ? "No deliveries or pickups assigned to you on this day." : "No deliveries or pickups on this day."}</p>}
        {stops.length > 0 && (
          <section data-route-card className="no-print card mb-5 p-4" aria-label="Today's route">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <Route className="h-5 w-5" aria-hidden /> Route
            </h2>
            <p className="mt-1 flex items-start gap-1.5 text-sm text-muted">
              <Warehouse className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {stockAddress ? (
                <span>
                  Starts and ends at {start.place ?? "stock"}: <span className="font-semibold text-navy">{stockAddress}</span>
                </span>
              ) : (
                <span>No stock address yet, so routes start from your location{staff.role === "owner" ? <> (<a className="font-semibold underline" href="/admin/delivery-settings#stock">set it in Delivery settings</a>)</> : ""}.</span>
              )}
            </p>
            {placeList.length > 1 && (
              <p className="mt-2 flex flex-wrap gap-2 text-sm" data-route-places>
                <span className="font-semibold">Start From:</span>
                {placeList.map((p) => (
                  <a key={p.name} className={`rounded-full border px-2 ${p.name === start.place ? "border-navy font-bold text-navy" : "border-line"}`} href={`?d=${day}&from=${encodeURIComponent(p.name)}`}>{p.name}</a>
                ))}
              </p>
            )}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {run.whole.map((l) => (
                <a key={l.url} data-route-whole href={l.url} target="_blank" rel="noopener noreferrer" className="btn-dark">
                  <Route className="h-4 w-4" aria-hidden /> {l.label}
                </a>
              ))}
              {run.remaining.map((l) => (
                <a key={l.url} data-route-remaining href={l.url} target="_blank" rel="noopener noreferrer" className="btn-ghost">
                  <Route className="h-4 w-4" aria-hidden /> {l.label}
                </a>
              ))}
            </div>
            {first && <LegLinks leg={first} prefix="First stop" />}
            {noAddress > 0 && <p className="mt-2 text-sm font-semibold text-[#b3261e]">{noAddress === 1 ? "1 stop has" : `${noAddress} stops have`} no address and {noAddress === 1 ? "is" : "are"} left out of the route.</p>}
          </section>
        )}
        <ol className="relative space-y-4 border-l-2 border-sky/60 pl-5">
          {stops.map(({ o, stop, done }) => {
            const c = customers.find((x) => x.id === o.customerId);
            const its = items.filter((i) => i.orderId === o.id);
            const tone = done ? "done" : toDeliver(o) && stop === "delivery" ? "scheduled" : "pending";
            return (
              <li key={`${o.id}-${stop}`} className="relative" data-stop={stop}>
                <span className="absolute -left-[29px] top-3 h-4 w-4 rounded-full border-2 border-white bg-navy ring-2 ring-sky" aria-hidden />
                <article className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold">
                      <Clock className="h-4 w-4" aria-hidden />
                      {/* a Mutze Shabbos delivery shows its own time, also after midnight (Abraham, Dec 1, 2026, 4:54 PM ET) */}
                      <span data-stop-time>{stop === "delivery" ? (mutzeTimeLabel(o.eventDate, o.deliveryTime, cutoff) ?? DELIVERY_WINDOW) : `By ${PICKUP_BY}`}</span>
                      <span className="text-muted">· {stop === "delivery" ? "Delivery" : "Pickup"} · Order number {orderNumber(o.id)}</span>
                      {canMove && (["up", "down"] as const).map((dir) => (
                        <form key={dir} action={moveStopAction} className="inline" data-move-stop={dir}>
                          <input type="hidden" name="day" value={day} />
                          <input type="hidden" name="shown" value={shownKeys} />
                          <input type="hidden" name="key" value={`${o.id}-${stop}`} />
                          <input type="hidden" name="dir" value={dir} />
                          <button className="btn-ghost px-2 py-0.5 text-xs" aria-label={`Move order ${orderNumber(o.id)} ${stop} ${dir === "up" ? "up" : "down"}`}>{dir === "up" ? "Up" : "Down"}</button>
                        </form>
                      ))}
                      {stop === "delivery" && <CertificateMissing o={o} />}
                      {careDue.get(o.id) && <span className="rounded bg-yellow-200 px-2 py-0.5 text-xs font-bold text-ink" data-stop-inspection-due>Inspection Due: {careDue.get(o.id)?.join(", ")}</span>}
                    </div>
                    {(() => {
                      const now = stages.get(`${o.id}-${stop}`);
                      const label = done ? (stop === "delivery" ? STAGE_LABEL.delivered : STAGE_LABEL.picked_up) : now ? STAGE_LABEL[now.stage] : STAGE_LABEL.booked;
                      return <Badge tone={now?.stage === "problem" ? "pending" : tone} data-stage={now?.stage ?? "booked"}>{label}{now?.at ? ` ${now.at.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}` : ""}</Badge>;
                    })()}
                  </div>
                  {staff.role !== "delivery" && (
                    <div className="mt-1 text-sm" data-stop-driver>
                      Driver: {driverOf(o, stop) ? <b>{driverNames.get(driverOf(o, stop)!) ?? "Unknown"}</b> : <b className="text-[#b3261e]">Not assigned</b>}
                      {schedList && driverOf(o, stop) && !sched.worksOn(schedList, driverNames.get(driverOf(o, stop)!), day) && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-bold" data-driver-off>Off This Day</span>}
                    </div>
                  )}
                  <div className="mt-2 text-lg font-bold">{c?.name || "Customer"}</div>
                  <div className="mt-0.5 flex items-start gap-1.5 text-sm">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {o.deliveryAddress ? (
                      <a className="underline-offset-2 hover:underline" href={`https://maps.google.com/?q=${encodeURIComponent(o.deliveryAddress)}`}>
                        {o.deliveryAddress}
                      </a>
                    ) : (
                      "No address"
                    )}
                  </div>
                  {addrMarks.get(o.id) && (
                    <div data-address-mark className="mt-1 rounded-lg bg-[#FFE6E4] px-2 py-1 text-sm font-bold text-[#b3261e]">
                      {addrMarks.get(o.id)}
                    </div>
                  )}
                  <div className="mt-0.5 text-sm text-muted">{its.map((i) => `${i.qty} × ${i.name}`).join(", ")}</div>
                  {/* New plan WF-4.4-3: the event details for the crew (only while eventDetailsOn is on) */}
                  {eventOn && ((line) => line && <div className="text-xs text-muted" data-stop-event-details>{line}</div>)(evm.eventLine(o.eventDetails, formatPhone))}
                  {/* New plan A458: the free accessories for the setup surface (stakes, sandbags), names and counts only, never a price */}
                  {((line) => line && <div className="text-sm font-semibold" data-stop-surface-accessories>{line}</div>)(surfaceStopLine(o.eventDetails))}
                  {/* New plan WF-5-13..16: the items' equipment details for the crew (only while equipmentDetailsOn is on) */}
                  {detailsOn && its.map((i, n) => ((line) => line && <div key={n} className="text-xs text-muted" data-stop-equipment-details>{i.name}: {line}</div>)(idm.detailsLine(i.details, idm.fieldsFor(catNames.get(i.categoryId) ?? "", soSt.equipmentDetailFields))))}
                  {(() => {
                    // Extra check HD1: a Delivery login sees the delivery directions only, never money lines
                    const note = staff.role === "delivery" ? driverNotes(o.notes) : o.notes;
                    return note ? <div className="mt-1 text-sm">Note: {note}</div> : null;
                  })()}
                  {stop === "delivery" && (notesBy.get(o.id) ?? []).map((m) => (
                    <div key={m.id} className="mt-1 text-sm" data-stop-delivery-note>
                      <span className="font-semibold">Caller&apos;s delivery note ({m.durationSec} seconds):</span> {m.transcription?.trim() || "(no words typed up yet)"}
                      {staff.role !== "delivery" && <audio controls preload="none" className="mt-1 w-full" src={`/api/admin/voicemail/${m.id}/audio`} />}
                    </div>
                  ))}
                  {o.deliveryInfo && <div className="mt-1 whitespace-pre-line text-sm" data-delivery-info><span className="font-semibold">Delivery info:</span> {o.deliveryInfo}</div>}
                  {!helperOnly(o, stop) && photos.some((p) => p.orderId === o.id && p.stop === stop) && (
                    <div className="mt-2 flex flex-wrap gap-2" data-stop-photos>
                      {photos
                        .filter((p) => p.orderId === o.id && p.stop === stop)
                        .map((p) => (
                          <a key={p.id} href={`/api/admin/photos/${p.id}`} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/api/admin/photos/${p.id}`} alt={`${stop === "delivery" ? "Delivery" : "Pickup"} photo for order ${o.id}`} className="h-20 w-20 rounded-lg border border-line object-cover" loading="lazy" />
                            {p.photoType && <span className="block text-center text-xs text-muted" data-photo-type-label>{PHOTO_TYPE_LABEL[p.photoType as keyof typeof PHOTO_TYPE_LABEL] ?? ""}</span>}
                          </a>
                        ))}
                    </div>
                  )}
                  {helperOnly(o, stop) ? (
                    <p className="mt-2 text-sm font-semibold text-muted" data-helper-stop>You Are the Helper on This Stop (the driver marks it done)</p>
                  ) : (
                    <>
                      {sigWords && stop === "delivery" && <SignaturePad orderId={o.id} words={sigWords} signed={signedIds.has(o.id)} />}
                      <StopActions orderId={o.id} phone={c?.phone ?? null} stop={stop} done={done} stage={stages.get(`${o.id}-${stop}`)?.stage} stepsDone={stages.get(`${o.id}-${stop}`)?.steps} labels={{ ...STAGE_LABEL, ...driverButtonNames() }} choices={driverList} stagesOff={stagesOff} extraStages={moreStages ? EXTRA_STAGES[stop] : undefined} freeText={freeTextOn} photoTypes={photoTypesOn ? { ...PHOTO_TYPE_LABEL } : undefined} problemKinds={problemTypesOn ? { ...PROBLEM_KINDS } : undefined} runningLate={runningLate} />
                      {stop === "pickup" && returnChecklist.has(o.id) && <ReturnChecklist orderId={o.id} units={returnChecklist.get(o.id)!.units} saved={returnChecklist.get(o.id)!.saved} />}
                      {stop === "pickup" && cleanMarks.has(o.id) && <CleanMark orderId={o.id} units={cleanMarks.get(o.id)!} />}
                    </>
                  )}
                  {(() => {
                    const leg = nextLeg(route, route.findIndex((r) => r.key === `${o.id}-${stop}`), stockAddress);
                    return leg ? <LegLinks leg={leg} prefix={leg.toStock ? "Then" : "Next"} /> : null;
                  })()}
                </article>
              </li>
            );
          })}
        </ol>
      </main>
    </div>
  );
}

/** "Next: Pick up · Name" with Google Maps and Waze buttons (large, thumb-friendly). */
function LegLinks({ leg, prefix }: { leg: NextLeg; prefix: string }) {
  return (
    <div data-next-leg className="no-print mt-3 rounded-xl border border-line bg-bg p-3">
      <div className="text-sm">
        <span className="font-bold">
          {prefix}: {leg.label}
        </span>
        <span className="block text-muted">{leg.address}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <a data-nav="google" href={leg.google} target="_blank" rel="noopener noreferrer" className="btn-ghost whitespace-nowrap px-3">
          <Navigation className="h-4 w-4 shrink-0" aria-hidden /> Google Maps
        </a>
        <a data-nav="waze" href={leg.waze} target="_blank" rel="noopener noreferrer" className="btn-ghost whitespace-nowrap px-3">
          <Navigation className="h-4 w-4 shrink-0" aria-hidden /> Waze
        </a>
      </div>
    </div>
  );
}
