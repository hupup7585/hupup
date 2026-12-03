import { Badge, Section } from "@/components/staff/ui";
import { getSettings } from "@/lib/settings";
import { rememberedDevices, signInReport } from "@/lib/known-devices";
import { alertDateTime } from "@/lib/voicemail";
import { clearAppCodeAction, removeDeviceAction, saveLoginSettingsAction, signOutEveryoneAction, signOutPersonAction, signOutSignInAction } from "./actions";
import Segmented from "@/components/Segmented";
import { db, schema } from "@/lib/db";
import { parseRoleKeep } from "@/lib/keep-signed-in";

/**
 * Sign-ins and devices (Abraham, Nov 29, 2026, 12:14 and 12:15 AM), Owner only: every sign-in and every device signed
 * in, with who, when (Eastern), the device and browser, about where (city and state from Vercel's free request
 * location, "unknown" if it sent none) and whether it is kept signed in. The Owner can sign out or remove any device.
 * Passwords and codes are never shown or kept here.
 */
export async function DevicesSection() {
  const now = new Date();
  const [report, devices, s, roles] = await Promise.all([signInReport(200, now), rememberedDevices(), getSettings(), db.select({ id: schema.staffRoles.id, name: schema.staffRoles.name, preset: schema.staffRoles.preset }).from(schema.staffRoles)]);
  // deep check A-07: a role the Owner made in Staff > Roles can have its own choice
  const ownRoles = roles.filter((r) => !r.preset).sort((a, b) => a.name.localeCompare(b.name));
  const roleKeep = parseRoleKeep((s as Record<string, unknown>).keepSignedInRoles);
  const active = report.filter((r) => !r.signedOutAt && r.expiresAt > now);
  // O4: who has an authenticator app set up (none until someone sets one up on My Account)
  const { isNotNull } = await import("drizzle-orm");
  const withApp = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(isNotNull(schema.adminUsers.totpOnAt)).catch(() => []);
  return (
    <div id="devices" className="space-y-6" data-devices-section>
      <Section title="Sign-in Settings">
        <form action={saveLoginSettingsAction} className="space-y-2 text-sm" data-login-settings>
          <p className="text-muted">
            &quot;Keep this device signed in&quot; is a box on the sign-in screen. Ticked, that computer or phone stays signed in until it is
            signed out or removed here; not ticked, a sign-in lasts 12 hours. Turn it off for a role and that role always gets the 12 hours.
          </p>
          <div className="flex items-center gap-2"><Segmented name="keepSignedInOwner" defaultOn={Boolean(s.keepSignedInOwner)} ariaLabel="Owner may keep a device signed in" /> Owner may keep a device signed in</div>
          <div className="flex items-center gap-2"><Segmented name="keepSignedInOffice" defaultOn={Boolean(s.keepSignedInOffice)} ariaLabel="Secretary may keep a device signed in" /> Secretary may keep a device signed in</div>
          <div className="flex items-center gap-2"><Segmented name="keepSignedInDriver" defaultOn={Boolean(s.keepSignedInDriver)} ariaLabel="Delivery drivers may keep a device signed in" /> Delivery drivers may keep a device signed in</div>
          {ownRoles.map((r) => (
            <label key={r.id} className="flex items-center gap-2" data-keep-role={r.id}>
              <select name={`keepRole_${r.id}`} defaultValue={roleKeep[r.id] ?? "same"} className="input w-auto">
                <option value="same">Same as Its Base Role</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
              {r.name} may keep a device signed in
            </label>
          ))}
          <div className="flex items-center gap-2"><Segmented name="newDeviceAlertOn" defaultOn={Boolean(s.newDeviceAlertOn)} ariaLabel="Alert me when a computer or phone signs in for the first time" /> Alert me when a computer or phone signs in for the first time (on Shabbos and Yom Tov the alert waits until they end)</div>
          <button className="btn-dark">Save</button>
        </form>
      </Section>

      {withApp.length > 0 && (
        <Section title="Authenticator Apps">
          <p className="mb-2 text-sm text-muted">These people give a code from their phone app at sign-in. If someone loses their phone and recovery codes, clear their app: they sign in as before and can set it up again on My Account.</p>
          <div className="flex flex-wrap gap-2 text-sm" data-app-code-people>
            {withApp.map((p) => (
              <form key={p.id} action={clearAppCodeAction}>
                <input type="hidden" name="userId" value={String(p.id)} />
                <button className="btn-ghost text-sm">Clear {p.name}&apos;s App</button>
              </form>
            ))}
          </div>
        </Section>
      )}

      <Section title={`Signed in now (${active.length})`}>
        <p className="mb-2 text-sm text-muted">Every browser signed in to Admin right now. Sign out ends that sign-in at once.</p>
        {active.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" data-sign-out-everywhere>
            {[...new Map(active.filter((r) => r.userId).map((r) => [r.userId, r.name])).entries()].map(([userId, name]) => (
              <form key={String(userId)} action={signOutPersonAction}>
                <input type="hidden" name="userId" value={String(userId)} />
                <button className="btn-ghost text-sm">Sign Out {name} Everywhere</button>
              </form>
            ))}
            <form action={signOutEveryoneAction}>
              <button className="btn-ghost text-sm" data-sign-out-everyone>Sign Out Everyone Else</button>
            </form>
          </div>
        )}
        {!active.length && <p className="text-muted">Nobody is signed in.</p>}
        <ul className="divide-y divide-line" data-signed-in-now>
          {active.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="text-sm">
                <b>{r.name}</b> · {r.deviceName} · {r.place} · since {alertDateTime(r.signedInAt)} {r.kept && <Badge tone="muted">Kept Signed In</Badge>}
              </div>
              <form action={signOutSignInAction}>
                <input type="hidden" name="id" value={r.id} />
                <button className="btn-ghost text-sm">Sign Out</button>
              </form>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`Remembered devices (${devices.length})`}>
        <p className="mb-2 text-sm text-muted">
          A computer or phone where someone signed in before. The Owner&apos;s remembered devices can still sign in with the right code or
          password while wrong tries from somewhere else have locked the account. Remove forgets the device and signs it out everywhere.
        </p>
        {!devices.length && <p className="text-muted">No remembered devices yet.</p>}
        <ul className="divide-y divide-line" data-remembered-devices>
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="text-sm">
                <b>{d.name}</b> · {d.device ?? "Unknown device"} · {d.place} · first {alertDateTime(d.createdAt)} · last {alertDateTime(d.lastSeenAt)}
              </div>
              <form action={removeDeviceAction}>
                <input type="hidden" name="id" value={d.id} />
                <button className="btn-ghost text-sm">Remove</button>
              </form>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Sign-in Report">
        <p className="mb-2 text-sm text-muted">Every sign-in, newest first (Eastern time). About where comes from the internet address, so it is only roughly right.</p>
        <table className="w-full text-sm" data-sign-in-report>
          <thead>
            <tr><th className="th">Who</th><th className="th">When</th><th className="th">How</th><th className="th">Device</th><th className="th">About Where</th><th className="th">Kept Signed In</th><th className="th">Now</th></tr>
          </thead>
          <tbody>
            {report.map((r) => (
              <tr key={r.id}>
                <td className="td">{r.name}{r.newDevice ? " (new device)" : ""}</td>
                <td className="td">{alertDateTime(r.signedInAt)}</td>
                <td className="td">{r.how}</td>
                <td className="td">{r.deviceName}</td>
                <td className="td">{r.place}</td>
                <td className="td">{r.kept ? "Yes" : "No"}</td>
                <td className="td">{r.out.words}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
