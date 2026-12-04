import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { dualDate } from "@/lib/dual-date";
import { isValidISO } from "@/lib/dates";
import { isDbId } from "@/lib/db-id";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

export const metadata = { title: "Route Packet · Admin" };
export const dynamic = "force-dynamic";

/** New plan A578 (Dec 3, 2026): one driver's day in one print: the stops in order, what to load, and document statuses. */
export default async function RoutePacketPage({ searchParams }: { searchParams: Promise<{ d?: string; driver?: string }> }) {
  await requireStaff(["owner", "secretary"]);
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const R = await import("@/lib/route-planner");
  if (!R.routePlannerOn(st)) notFound();
  const sp = await searchParams;
  const driver = Number(sp.driver);
  if (!sp.d || !isValidISO(sp.d) || !isDbId(driver)) notFound();
  const day = sp.d;
  const p = await R.plan(day, st);
  const route = p.routes.get(driver);
  const [u] = await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, driver)).limit(1);
  const P = await import("@/lib/pull-sheet");
  const sheet = await P.pullSheet(day, st, { driverId: driver });
  const D = await import("@/lib/sign-docs");
  const docs = D.signDocsOn(st) ? await D.docsForOrders([...new Set((route?.rows ?? []).map((s) => s.orderId).filter(Boolean))]) : [];
  const { clockText } = await import("@/lib/event-details");
  return (
    <div className="mx-auto w-full max-w-3xl text-sm">
      <h1 className="mb-1 text-2xl font-black">Route Packet: {u?.name ?? "Driver"}</h1>
      <p className="mb-3">{dualDate(day)} · {route?.rows.length ?? 0} stops · {route?.miles ?? 0} mi</p>
      <ol className="space-y-3">
        {(route?.rows ?? []).map((s, i) => {
          const lines = sheet.find((x) => x.orderId === s.orderId && x.kind === s.stop)?.lines ?? [];
          const mine = docs.filter((d) => d.orderId === s.orderId);
          return (
            <li key={s.key} className="break-inside-avoid rounded border border-line p-3">
              <b>{i + 1}. {s.label}</b>{s.arrive !== null ? ` · about ${clockText(s.arrive)}` : ""}
              <span className="block">{s.address}</span>
              {lines.length > 0 && <ul className="mt-1 list-disc pl-5">{lines.map((l) => <li key={l.key}>{l.qty} × {l.name}</li>)}</ul>}
              {mine.length > 0 && <p className="mt-1">Documents: {mine.map((d) => `${d.title} (${D.statusLabel(d)})`).join(", ")}</p>}
            </li>
          );
        })}
      </ol>
      {!route && <p className="text-muted">This driver has no stops on this day.</p>}
    </div>
  );
}
