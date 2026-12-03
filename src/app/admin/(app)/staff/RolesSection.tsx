"use client";

import { useState, useTransition } from "react";
import { createRoleAction, removeRoleAction, renameRoleAction, saveRolePermsAction, saveStaffContactAction, setPersonOverrideAction, setPersonRoleAction, type RoleResult } from "./roles-actions";

/**
 * Roles and permissions (Abraham, Dec 1, 2026, 10:31 PM ET): roles with any name, ticks per screen and per action,
 * each person's role, their own changes on top, and their email and PIN. The Owner can always do everything.
 */
export type PermItem = { key: string; label: string; group: string };
export type RoleRow = { id: number; name: string; preset: string | null; perms: string[] };
export type PersonRow = { id: number; name: string; kind: string; roleId: number | null; overrides: Record<string, boolean>; email: string | null; hasPin: boolean; roleName: string };

function groupsOf(items: PermItem[]) {
  const out = new Map<string, PermItem[]>();
  for (const p of items) out.set(p.group, [...(out.get(p.group) ?? []), p]);
  return [...out.entries()];
}

function Msg({ m }: { m: RoleResult | null }) {
  if (!m) return null;
  return <p className={`mt-2 text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`} role="status">{m.message}</p>;
}

function RoleEditor({ role, screens, actions, canEdit }: { role: RoleRow; screens: PermItem[]; actions: PermItem[]; canEdit: boolean }) {
  const [ticks, setTicks] = useState(new Set(role.perms));
  const [name, setName] = useState(role.name);
  const [msg, setMsg] = useState<RoleResult | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<RoleResult>) => start(async () => setMsg(await f()));
  const flip = (k: string, on: boolean) => setTicks((t) => { const n = new Set(t); if (on) n.add(k); else n.delete(k); return n; });
  const box = (p: PermItem) => (
    <label key={p.key} className="flex items-start gap-2 py-0.5 text-sm">
      <input type="checkbox" checked={ticks.has(p.key)} disabled={!canEdit || pending} onChange={(e) => flip(p.key, e.target.checked)} data-perm={p.key} />
      <span>{p.label}</span>
    </label>
  );
  return (
    <details className="rounded-xl border border-line p-3" data-role={role.id}>
      <summary className="cursor-pointer font-bold">
        {role.name} {role.preset && <span className="text-sm font-normal text-muted">(Preset)</span>} <span className="text-sm font-normal text-muted">· {ticks.size} ticked</span>
      </summary>
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="label">Role Name</span>
            <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => renameRoleAction(role.id, name))}>Rename</button>
          {!role.preset && (
            <button type="button" className="btn-ghost text-red-700" disabled={pending} onClick={() => { if (confirm(`Remove the role "${role.name}"? Its people go back to the preset role of their kind.`)) run(() => removeRoleAction(role.id)); }}>
              Remove Role
            </button>
          )}
        </div>
      )}
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="font-semibold">Screens It Can See</h4>
          {groupsOf(screens).map(([g, items]) => (
            <div key={g} className="mt-2">
              <div className="text-xs font-semibold text-muted">{g}</div>
              {items.map(box)}
            </div>
          ))}
        </div>
        <div>
          <h4 className="font-semibold">What It Can Do</h4>
          {groupsOf(actions).map(([g, items]) => (
            <div key={g} className="mt-2">
              <div className="text-xs font-semibold text-muted">{g}</div>
              {items.map(box)}
            </div>
          ))}
        </div>
      </div>
      {canEdit && (
        <button type="button" className="btn-dark mt-3" disabled={pending} onClick={() => run(() => saveRolePermsAction(role.id, [...ticks]))} data-save-role={role.id}>
          Save Ticks
        </button>
      )}
      <Msg m={msg} />
    </details>
  );
}

function PersonEditor({ person, roles, all, canRoles, canStaff }: { person: PersonRow; roles: RoleRow[]; all: PermItem[]; canRoles: boolean; canStaff: boolean }) {
  const [msg, setMsg] = useState<RoleResult | null>(null);
  const [pending, start] = useTransition();
  const [email, setEmail] = useState(person.email ?? "");
  const [pin, setPin] = useState("");
  const run = (f: () => Promise<RoleResult>) => start(async () => setMsg(await f()));
  const current = person.roleId ?? roles.find((r) => r.preset === person.kind)?.id ?? "";
  return (
    <details className="rounded-xl border border-line p-3" data-person={person.id}>
      <summary className="cursor-pointer font-bold">
        {person.name} <span className="text-sm font-normal text-muted">· {person.roleName}{Object.keys(person.overrides).length ? ` · ${Object.keys(person.overrides).length} own changes` : ""}</span>
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <label className="block">
          <span className="label">Role</span>
          <select className="input" defaultValue={String(current)} disabled={!canRoles || pending} onChange={(e) => run(() => setPersonRoleAction(person.id, Number(e.target.value)))}>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Email</span>
          <input className="input" type="email" value={email} disabled={!canStaff} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">PIN {person.hasPin ? "(Saved; Type a New One to Change It)" : "(None Yet)"}</span>
          <input className="input" inputMode="numeric" autoComplete="off" value={pin} maxLength={8} disabled={!canStaff} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="4 to 8 digits" />
        </label>
      </div>
      {canStaff && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-dark" disabled={pending} onClick={() => run(async () => { const r = await saveStaffContactAction(person.id, email, pin); if (r.ok) setPin(""); return r; })}>Save Email and PIN</button>
          {person.hasPin && <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => saveStaffContactAction(person.id, email, "", true))}>Remove PIN</button>}
        </div>
      )}
      <h4 className="mt-4 font-semibold">Own Changes on Top of the Role</h4>
      <p className="text-sm text-muted">&ldquo;As the Role&rdquo; follows the role&rsquo;s tick. &ldquo;Allow&rdquo; or &ldquo;Take Away&rdquo; is for this person only.</p>
      <div className="mt-2 grid gap-x-6 gap-y-1 md:grid-cols-2">
        {all.map((p) => {
          const v = p.key in person.overrides ? (person.overrides[p.key] ? "allow" : "deny") : "role";
          return (
            <label key={p.key} className="flex items-center justify-between gap-2 text-sm">
              <span>{p.label}</span>
              <select className="input w-36 py-1" defaultValue={v} disabled={!canRoles || pending} onChange={(e) => run(() => setPersonOverrideAction(person.id, p.key, e.target.value as "role" | "allow" | "deny"))} data-override={p.key}>
                <option value="role">As the Role</option>
                <option value="allow">Allow</option>
                <option value="deny">Take Away</option>
              </select>
            </label>
          );
        })}
      </div>
      <Msg m={msg} />
    </details>
  );
}

export function RolesSection({ roles, screens, actions, people, canRoles, canStaff }: { roles: RoleRow[]; screens: PermItem[]; actions: PermItem[]; people: PersonRow[]; canRoles: boolean; canStaff: boolean }) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState<"secretary" | "delivery" | "manager" | "bookkeeping" | "none">("none");
  const [msg, setMsg] = useState<RoleResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4" data-roles>
      <p className="text-sm text-muted">The Owner can always see and do everything. Everyone else sees only the screens ticked for their role, and can do only the actions ticked, with their own changes on top.</p>
      {canRoles && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="label">New Role Name</span>
            <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="For example Bookkeeper" />
          </label>
          <label className="block">
            <span className="label">Copy Ticks From</span>
            <select className="input" value={from} onChange={(e) => setFrom(e.target.value as typeof from)}>
              <option value="none">Nothing Ticked</option>
              <option value="secretary">{roles.find((r) => r.preset === "secretary")?.name ?? "Secretary"}</option>
              <option value="delivery">{roles.find((r) => r.preset === "delivery")?.name ?? "Delivery"}</option>
              <option value="manager">Manager (Starting Ticks)</option>
              <option value="bookkeeping">Bookkeeping (Starting Ticks)</option>
            </select>
          </label>
          <button type="button" className="btn-dark" disabled={pending} onClick={() => start(async () => { const r = await createRoleAction(name, from); setMsg(r); if (r.ok) setName(""); })}>Add Role</button>
        </div>
      )}
      <Msg m={msg} />
      <div className="space-y-2">
        {roles.map((r) => <RoleEditor key={`${r.id}:${r.perms.join(",")}:${r.name}`} role={r} screens={screens} actions={actions} canEdit={canRoles} />)}
      </div>
      <h3 className="pt-2 text-lg font-bold">Each Person</h3>
      {!people.length && <p className="text-muted">No staff accounts yet.</p>}
      <div className="space-y-2">
        {people.map((p) => <PersonEditor key={p.id} person={p} roles={roles} all={[...screens, ...actions]} canRoles={canRoles} canStaff={canStaff} />)}
      </div>
    </div>
  );
}
