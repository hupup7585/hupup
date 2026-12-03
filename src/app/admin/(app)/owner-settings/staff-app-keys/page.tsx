import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { ALL_SCOPES, SCOPES, apiV1On, listStaffKeys } from "@/lib/api-v1";
import StaffKeysForm from "./StaffKeysForm";

export const metadata = { title: "Staff App Keys | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/**
 * New plan WF-8 / CA-1 / ED-1 (Abraham, Dec 3, 2026, 1:39 PM ET): keys for a future staff or driver app (/api/v1/staff).
 * The Owner himself only. A key is shown once when made, then only its first letters; revoking stops it at once and
 * keeps it on the list. Staff only: there are no customer logins.
 */
export default async function StaffAppKeysPage() {
  const me = await requireOwner("/admin/owner-settings/staff-app-keys");
  if (me.role !== "owner") redirect("/admin");
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true)).orderBy(asc(schema.adminUsers.name));
  const rows = (await listStaffKeys()).map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null, revokedAt: r.revokedAt?.toISOString() ?? null }));
  const on = await apiV1On();
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Staff and Logins
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Staff App Keys</h1>
      <p className="mb-4 mt-1 text-muted">
        Keys for a future staff or driver app. Each key belongs to one staff member and can only see what you tick, with the same screen ticks as
        Admin. A driver key never sees prices, balances or payments. Every change made with a key is in the Activity log.
      </p>
      <p className="mb-4 text-sm" data-api-v1-state>
        {on ? (
          <b className="text-[#13895C]">The staff app connection is on.</b>
        ) : (
          <>
            <b>The staff app connection is off</b>, so no key works yet. Turn it on in{" "}
            <Link className="font-semibold text-navy underline" href="/admin/config?q=staff app connection">All Settings</Link>.
          </>
        )}
      </p>
      <StaffKeysForm staff={staff} scopes={ALL_SCOPES.map((id) => ({ id, label: SCOPES[id].label, kinds: SCOPES[id].kinds }))} rows={rows} />
    </div>
  );
}
