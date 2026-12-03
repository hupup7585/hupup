import { asc } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { Badge, PageHeader, Section } from "@/components/staff/ui";
import { AddStaffForm, OwnerUsernameForm, StaffRowActions } from "./StaffForms";
import { getSettings } from "@/lib/settings";
import { SimpleStaff } from "./SimpleStaff";
import { DevicesSection } from "./DevicesSection";
import SignInRulesForm from "./SignInRulesForm";
import { DEFAULT_WAYS, SIGN_IN_WAYS, parseWays, signInNumbers, type SignInWay } from "@/lib/sign-in-rules";
import { RolesSection, type PersonRow } from "./RolesSection";
import { ACTIONS, SECTIONS } from "@/lib/permissions";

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

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ new?: string; access?: string }> }) {
  const me = await requireOwner("/admin/staff");
  await loadWords(); // the role names in the Owner's words (Settings > Wording, Staff role names)
  const n = { owner: word("roles.owner"), secretary: word("roles.secretary"), delivery: word("roles.delivery") };
  const [users, settings] = await Promise.all([db.select().from(schema.adminUsers).orderBy(asc(schema.adminUsers.name)), getSettings()]);
  // Sign-in locks (Hark for Abraham, Dec 1, 2026): the 24-hour code lock (drivers' only way in) or the password lock
  const { codeLockedUntil } = await import("@/lib/auth");
  const codeLocks = new Map(await Promise.all(users.map(async (u) => [u.id, await codeLockedUntil(u.phone)] as const)));
  // Refund anytime (Nov 30, 2026): which Secretaries the Owner allowed to refund (no row = not allowed, as today)
  const refundRows = await db.select().from(schema.userPermissionOverrides);
  const allowedToRefund = new Set(refundRows.filter((r) => r.permission === "refunds" && r.allowed).map((r) => r.userId));
  // Roles and permissions (Abraham, Dec 1, 2026): the roles, each person's role and own changes
  const { can, listRoles } = await import("@/lib/staff-perms");
  const roles = (await listRoles()).map((r) => ({ id: r.id, name: r.name, preset: r.preset, perms: r.perms ?? [] }));
  const [canRoles, canStaff] = await Promise.all([can(me, "action:manageRoles"), can(me, "action:manageStaff")]);
  const people: PersonRow[] = users
    .filter((u) => u.role !== "owner")
    .map((u) => {
      const own = Object.fromEntries(refundRows.filter((r) => r.userId === u.id).map((r) => [r.permission, r.allowed]));
      const roleName = roles.find((r) => (u.roleId ? r.id === u.roleId : r.preset === u.role))?.name ?? u.role;
      return { id: u.id, name: u.name, kind: u.role, roleId: u.roleId, overrides: own, email: u.email, hasPin: Boolean(u.pinHash), roleName };
    });
  // New plan WF-13-6 (Website-First p.9, Dec 3, 2026): time-limited access, shown while the switch is on (Owner only)
  const accessOn = me.role === "owner" && (settings as { supportAccessOn?: unknown }).supportAccessOn === true;
  const accessMsg = accessOn ? (await searchParams).access : undefined;
  const { setAccessEndAction } = await import("./access-actions");
  const { dualDateTime } = await import("@/lib/dual-date");
  const accessSection = accessOn ? (
    <Section title="Time-Limited Access">
      <p className="text-sm text-muted">Give someone access until a set day (a helper for a busy week, or an outside support person). After the end of that day they are signed out everywhere and can&rsquo;t sign in. Every change is in the Activity log.</p>
      {accessMsg && <p className="mt-2 text-sm font-semibold text-navy" data-access-message>{accessMsg}</p>}
      <ul className="mt-3 divide-y divide-line" data-access-list>
        {users.filter((u) => u.role !== "owner" && u.active).map((u) => {
          const ended = Boolean(u.accessExpiresAt && u.accessExpiresAt <= new Date());
          return (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-access-row={u.id}>
              <span>
                <b>{u.name}</b>{" "}
                <span className="text-sm text-muted">{u.accessExpiresAt ? `${ended ? "Access ended" : "Access ends"} ${dualDateTime(u.accessExpiresAt)}` : "No end day"}</span>
              </span>
              <form action={setAccessEndAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="userId" value={u.id} />
                <label className="text-sm"><span className="sr-only">Last Day of Access</span><input name="lastDay" type="date" className="input" aria-label="Last Day of Access" /></label>
                <button className="btn-ghost text-sm">Set Last Day</button>
                {u.accessExpiresAt && <button className="btn-ghost text-sm" name="clear" value="1">Remove End Day</button>}
              </form>
            </li>
          );
        })}
      </ul>
    </Section>
  ) : null;
  // New plan WF-13-8: who has set up two-step sign-in, with a reset for a lost phone (while the switch is on)
  const twoStepOnNow = me.role === "owner" && (settings as { mfaRequiredOn?: unknown }).mfaRequiredOn === true;
  const { resetTwoStepAction } = await import("./access-actions");
  const twoStepSection = twoStepOnNow ? (
    <Section title="Two-Step Sign-in">
      <p className="text-sm text-muted">The Owner, and anyone whose role has the tick &ldquo;Must Use Two-Step Sign-in&rdquo;, enters a code from an authenticator app after signing in. Someone who lost their phone can use a recovery code, or you can reset it here.</p>
      {!accessOn && (await searchParams).access && <p className="mt-2 text-sm font-semibold text-navy">{(await searchParams).access}</p>}
      <ul className="mt-3 divide-y divide-line" data-two-step-list>
        {users.filter((u) => u.active).map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-two-step-row={u.id}>
            <span><b>{u.name}</b> <span className="text-sm text-muted">{u.totpEnabledAt ? `Set up ${dualDateTime(u.totpEnabledAt)}` : "Not set up yet"}</span></span>
            {u.totpEnabledAt && <form action={resetTwoStepAction}><input type="hidden" name="userId" value={u.id} /><button className="btn-ghost text-sm">Reset Two-Step Sign-in</button></form>}
          </li>
        ))}
      </ul>
    </Section>
  ) : null;
  const rolesSection = (
    <Section title="Roles and Permissions">
      <RolesSection roles={roles} screens={SECTIONS.map(({ key, label, group }) => ({ key, label, group }))} actions={ACTIONS} people={people} canRoles={canRoles} canStaff={canStaff} />
    </Section>
  );
  // Q55 (Abraham, Dec 1, 2026): who lifted each person's sign-in lock last, and when
  const { desc, eq: eqOp } = await import("drizzle-orm");
  const lifts = await db.select({ entityId: schema.auditLog.entityId, by: schema.auditLog.userId, at: schema.auditLog.createdAt }).from(schema.auditLog).where(eqOp(schema.auditLog.action, "staff.lockout_lifted")).orderBy(desc(schema.auditLog.createdAt)).limit(500);
  const nameOf = (id: number | null) => (id ? (users.find((x) => x.id === id)?.name ?? "Staff") : n.owner);
  const lastLift = new Map<number, string>();
  for (const l of lifts) {
    const id = Number(l.entityId);
    if (!lastLift.has(id)) lastLift.set(id, `Sign-in lock last lifted by ${nameOf(l.by)} on ${l.at.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET.`);
  }
  const tries = await (await import("@/lib/auth")).signInTryLimits();
  // Item 64 (Dec 2, 2026): sign-in numbers and ways, Owner only
  const signNums = signInNumbers(settings as unknown as Record<string, unknown>);
  const savedWays = parseWays((settings as unknown as Record<string, unknown>).signInWays);
  const signInSection = me.role === "owner" && (
    <Section title="Sign-in Rules">
      <SignInRulesForm
        initial={{ lockMinutes: String(signNums.lockMinutes), codeMinutes: String(signNums.codeMinutes), codeTries: String(signNums.codeTries), sessionHours: String(signNums.sessionHours), codeSends: String(signNums.codeSends), passTries: String(tries.password), codeTriesDay: String(tries.code), passwordMin: String(signNums.passwordMin), ways: { secretary: savedWays.secretary ?? DEFAULT_WAYS.secretary, delivery: savedWays.delivery ?? DEFAULT_WAYS.delivery } }}
        roles={[{ id: "secretary", name: n.secretary }, { id: "delivery", name: n.delivery }]}
        ways={(Object.keys(SIGN_IN_WAYS) as SignInWay[]).map((id) => ({ id, name: SIGN_IN_WAYS[id] }))}
      />
    </Section>
  );
  const lockedNow = (u: (typeof users)[number]) => Boolean(codeLocks.get(u.id)) || Boolean(u.lockedUntil && u.lockedUntil > new Date());
  // The simple Staff page (Abraham, Nov 26, 2026, 4:07 PM): shown with ?new=1 until he approves the screenshots
  // Deep check AD-10: which Staff page opens (full = today; simple; or per person), ?new=1 / ?new=0 still pick one
  const simple = (await import("@/lib/staff-page-choice")).useSimpleStaffPage(settings as unknown as Record<string, unknown>, { id: me.userId ?? null, name: me.name ?? null }, (await searchParams).new);
  if (simple) {
    const rows = users.map((u) => ({ id: u.id, name: u.name, role: u.role, phone: u.phone, phoneShown: formatPhone(u.phone), username: u.username, googleEmail: u.googleEmail, active: u.active, hasPassword: Boolean(u.passwordHash), isSelf: u.id === me.userId, locked: lockedNow(u), canRefund: allowedToRefund.has(u.id), liftedNote: lastLift.get(u.id) ?? null }));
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
        {rolesSection}
        {accessSection}
        {twoStepSection}
        {signInSection}
        {me.role === "owner" && <DevicesSection />}
      </div>
    );
  }
  return (
    <div className="w-full space-y-6">
      <PageHeader title="Staff" subtitle="Accounts are deactivated, never deleted. Deactivating signs the person out everywhere." />
      {me.role === "owner" && (
        <Section title="Your Sign-in Username">
          <OwnerUsernameForm initial={settings.ownerUsername} />
        </Section>
      )}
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
                {settings.staffLastActiveOn === true && (
                  <div className="text-xs text-muted" data-last-active>
                    Last used Admin: {u.lastActiveAt ? u.lastActiveAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) : "not since this was turned on"}
                  </div>
                )}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={u.role === "owner" ? "done" : u.role === "secretary" ? "scheduled" : "pending"}>{n[u.role as keyof typeof n] ?? u.role}</Badge>
                  {!u.active && <Badge tone="muted">Deactivated</Badge>}
                  {u.passwordHash && <Badge tone="muted">Password Set</Badge>}
                  {u.googleEmail && <Badge tone="muted">Google Sign-in</Badge>}
                  {lockedNow(u) && <Badge tone="alert">Locked</Badge>}
                </div>
                {lastLift.get(u.id) && <div className="mt-1 text-sm text-muted" data-last-lift>{lastLift.get(u.id)}</div>}
              </div>
              <StaffRowActions userId={u.id} role={u.role} active={u.active} username={u.username} googleEmail={u.googleEmail} locked={lockedNow(u)} canRefund={allowedToRefund.has(u.id)} />
            </li>
          ))}
        </ul>
      </Section>
      <p className="text-sm text-muted" data-sign-in-tries>
        Sign-in locks after {tries.password} wrong passwords in a row (for {signNums.lockMinutes} minutes) or {tries.code} wrong codes in 24 hours (for 24 hours).{me.role === "owner" && <> Change these numbers in Sign-in Rules on this page.</>}
      </p>
      {rolesSection}
      {accessSection}
      {twoStepSection}
      {signInSection}
      {/* Sign-ins and devices (Abraham, Nov 29, 2026) */}
      {me.role === "owner" && <DevicesSection />}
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
