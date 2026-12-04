import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { db } from "@/lib/db";
import { todayISO, addDays } from "@/lib/dates";

export const metadata = { title: "Season Rules | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Admin idea #10 (Dec 4, 2026): season rules, Owner only. The rules are edited in All Settings; this page shows them. */
export default async function SeasonRulesPage() {
  await requireOwner("/admin/owner-settings/season-rules");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { parseSeasonRules, seasonConflicts } = await import("@/lib/season-rules");
  const rules = parseSeasonRules(st.seasonRules);
  const { schema } = await import("@/lib/db");
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products);
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories);
  const nameOf = (r: (typeof rules)[number]) => ("item" in r.target ? products.find((p) => p.id === (r.target as { item: number }).item)?.name ?? `Item ${(r.target as { item: number }).item}` : `All of ${cats.find((c) => c.id === (r.target as { category: number }).category)?.name ?? `category ${(r.target as { category: number }).category}`}`);
  const today = todayISO();
  const clashes = await seasonConflicts(db, today, addDays(today, 365));
  const on = st.seasonRulesOn === true;
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Season Rules</p>
      <h1 className="text-2xl font-black sm:text-3xl">Season Rules</h1>
      <p className="mb-4 mt-1 text-muted">Close items for the season, for example paddle boats from November 15 to April 1. A closed item shows as not available on the website, on the phone and in Admin. Bookings already made are never changed or cancelled.</p>
      <section className="card mb-4 grid gap-2 p-4" data-season-rules>
        <p>Switch: <strong>{on ? "On" : "Off"}</strong>{on ? "" : " (today: no item is closed by date)"}. <Link className="font-semibold text-navy underline" href="/admin/config?q=Season">Change the Switch and the Rules</Link></p>
        {rules.length ? (
          <ul className="list-disc pl-5 text-sm">{rules.map((r) => <li key={r.line}>{nameOf(r)}: closed {r.from} to {r.to}{r.yearly ? ", every year" : ", one time"}</li>)}</ul>
        ) : <p className="text-sm text-muted">No rules yet.</p>}
      </section>
      <section className="card grid gap-2 p-4" data-season-clashes>
        <h2 className="text-xl font-black">Bookings on Closed Days</h2>
        {clashes.length ? (
          <ul className="text-sm">{clashes.slice(0, 200).map((c) => <li key={`${c.orderId}-${c.productId}-${c.day}`}><Link className="underline" href={`/admin/orders/${c.orderId}`}>Order {c.orderId}</Link> on {c.day}: {products.find((p) => p.id === c.productId)?.name ?? `item ${c.productId}`}</li>)}</ul>
        ) : <p className="text-sm text-muted">None in the next year.</p>}
      </section>
    </div>
  );
}
