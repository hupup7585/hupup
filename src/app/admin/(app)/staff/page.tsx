import { asc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { Badge, PageHeader, Section } from "@/components/staff/ui";
import { AddStaffForm, OwnerUsernameForm, StaffRowActions } from "./StaffForms";
import { getSettings } from "@/lib/settings";
import { SimpleStaff } from "./SimpleStaff";
import { DevicesSection } from "./DevicesSection";

export const dynamic = "force-dynamic";

/** Owner only: staff accounts. Owner and Secretary may use a password or a texted code; Delivery a texted code only. */
/** SMS v3 (Abraham): who can do what. The server enforces the same rules on every screen and action. */
const ROLE_TABLE: [string, string, string, string][] = [
  ["Promo campaigns", "Write, approve, cancel and send", "Send approved campaigns to eligible customers only (6-a-year limit); see campaign history and results", "No access"],
  ["Text consent records and text history", "Full access", "View on customer records", "No access"],
  ["Texting customers", "Approved templates and replies", "Approved templates (booking confirmations, payment links)", "Approved delivery templates only, to customers who agreed to order texts, with an optional proof photo; never promos"],
  ["Bookings, calendar, customers", "Full access", "Full access", "Only their own delivery and pickup stops"],
  ["Staff accounts and permissions", "Full access", "No access", "No access"],
  ["Settings, phone system, bookkeeping", "Full access", "No access", "No access"],
];

import { loadWords, word } from "@/lib/customer-words";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const me = await requireOwner();
  await loadWords(); // the role names in the Owner's words (Settings > Wording, Staff role names)
  const n = { owner: word("roles.owner"), secretary: word("roles.secretary"), delivery: word("roles.delivery") };
  const [users, settings] = await Promise.all([db.select().from(schema.adminUsers).orderBy(asc(schema.adminUsers.name)), getSettings()]);
  // Sign-in locks (Hark for Abraham, Dec 1, 2026): the 24-hour code lock (drivers' only way in) or the password lock
  const { codeLockedUntil } = await import("@/lib/auth");
  const codeLocks = new Map(await Promise.all(users.map(async (u) => [u.id, await codeLockedUntil(u.phone)] as const)));
  // Refund anytime (Nov 30, 2026): which Secretaries the Owner allowed to refund (no row = not allowed, as today)
  const refundRows = await db.select().from(schema.userPermissionOverrides);
  const allowedToRefund = new Set(refundRows.filter((r) => r.permission === "refunds" && r.allowed).map((r) => r.userId));
  const lockedNow = (u: (typeof users)[number]) => Boolean(codeLocks.get(u.id)) || Boolean(u.lockedUntil && u.lockedUntil > new Date());
  // The simple Staff page (Abraham, Nov 26, 2026, 4:07 PM): shown with ?new=1 until he approves the screenshots
  if ((await searchParams).new === "1") {
    const rows = users.map((u) => ({ id: u.id, name: u.name, role: u.role, phone: u.phone, phoneShown: formatPhone(u.phone), username: u.username, googleEmail: u.googleEmail, active: u.active, hasPassword: Boolean(u.passwordHash), isSelf: u.id === me.userId, locked: lockedNow(u), canRefund: allowedToRefund.has(u.id) }));
    return (
      <div className="w-full space-y-6">
        <PageHeader title="Staff" subtitle="Who can sign in to Admin, and what they can do." />
        <SimpleStaff rows={rows} ownerUsername={settings.ownerUsername} ownerHasRow={rows.some((r) => r.isSelf)} roleNames={n} />
        <details className="rounded-2xl border border-line bg-white p-4">
          <summary className="cursor-pointer text-base font-bold">What Each Role Can Do</summary>
          <ul className="mt-3 space-y-2 text-base">
            {ROLE_TABLE.map(([area, o, se, d]) => (
              <li key={area}><b>{area}:</b> {n.owner}: {o}. {n.secretary}: {se}. {n.delivery}: {d}.</li>
            ))}
          </ul>
        </details>
        <DevicesSection />
      </div>
    );
  }
  return (
    <div className="w-full space-y-6">
      <PageHeader title="Staff" subtitle="Accounts are deactivated, never deleted. Deactivating signs the person out everywhere." />
      <Section title="Your Sign-in Username">
        <OwnerUsernameForm initial={settings.ownerUsername} />
      </Section>
      <Section title="Add a Staff Member">
        <AddStaffForm />
      </Section>
      <Section title={`Accounts (${users.length})`}>
        {!users.length && <p className="text-muted">No staff accounts yet. The owner signs in with the owner phone.</p>}
        <ul className="divide-y divide-line">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div>
                <div className="font-bold">{u.name}</div>
                <div className="text-sm text-muted">{u.username ? `Username ${u.username} · ` : ""}{formatPhone(u.phone)}{u.email ? ` · ${u.email}` : ""}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={u.role === "owner" ? "done" : u.role === "secretary" ? "scheduled" : "pending"}>{n[u.role as keyof typeof n] ?? u.role}</Badge>
                  {!u.active && <Badge tone="muted">Deactivated</Badge>}
                  {u.passwordHash && <Badge tone="muted">Password Set</Badge>}
                  {u.googleEmail && <Badge tone="muted">Google Sign-in</Badge>}
                  {lockedNow(u) && <Badge tone="alert">Locked</Badge>}
                </div>
              </div>
              <StaffRowActions userId={u.id} role={u.role} active={u.active} username={u.username} googleEmail={u.googleEmail} locked={lockedNow(u)} canRefund={allowedToRefund.has(u.id)} />
            </li>
          ))}
        </ul>
      </Section>
      {/* Sign-ins and devices (Abraham, Nov 29, 2026) */}
      <DevicesSection />
      <Section title="What Each Role Can Do">
        <table className="w-full text-sm" data-staff-permissions>
          <thead>
            <tr><th className="th">Area</th><th className="th">{n.owner}</th><th className="th">{n.secretary}</th><th className="th">{n.delivery}</th></tr>
          </thead>
          <tbody>
            {ROLE_TABLE.map(([area, o, se, d]) => (
              <tr key={area} className="border-t border-line align-top">
                <td className="py-2 font-semibold">{area}</td>
                <td className="py-2">{o}</td>
                <td className="py-2">{se}</td>
                <td className="py-2">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-sm text-muted">Every staff action is logged with the person&rsquo;s name, date and time (Activity).</p>
      </Section>
    </div>
  );
}
