import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireStaff, smsLoginActive } from "@/lib/auth";
import { formatPhone } from "@/lib/phone";
import PasswordForm from "./PasswordForm";
import { cookies } from "next/headers";
import { confirmAuthAppAction, removeAuthAppAction, setSignInWayAction, signOutOtherDevicesAction, startAuthAppAction } from "./actions";
import { and, gt } from "drizzle-orm";

export const dynamic = "force-dynamic";
export const metadata = { title: "My account | Hup Up Attractions" };

/** My account: Owner and Secretary set their own password (Delivery signs in with text codes only). */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ saved?: string; others?: string; app?: string }> }) {
  const me = await requireStaff(["owner", "secretary"]);
  const { saved, others, app } = await searchParams;
  // decided item A35 (Off): the authenticator app, while the Owner's switch is on
  const aa = await import("@/lib/auth-app");
  const appOn = aa.authAppOn((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const appState = appOn && me.userId ? await aa.authAppState(me.userId) : "off";
  const pendingKey = appState === "pending" && me.userId ? await aa.pendingKeyFor(me.userId, me.name || me.phone) : null;
  const way = (await cookies()).get("hup_signin_way")?.value ?? "password";
  const sessions = me.userId ? await db.select({ id: schema.adminSessions.id }).from(schema.adminSessions).where(and(eq(schema.adminSessions.userId, me.userId), gt(schema.adminSessions.expiresAt, new Date()))) : [];
  const [u] = me.userId ? await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, me.userId)).limit(1) : [];
  return (
    <div className="w-full" data-account>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">My Account</h1>
      <p className="mb-5 text-muted">
        {me.name} · <span className="capitalize">{me.role}</span> · {formatPhone(me.phone)}{u?.username ? ` · username ${u.username}` : ""}
      </p>
      <p className="mb-4"><a className="text-navy underline" href="/admin/my-settings">Settings I May Change</a></p>
      <section className="card mb-5 p-5" data-signin-way>
        <h2 className="mb-1 text-lg font-bold">My Preferred Sign-in Way</h2>
        <p className="mb-3 text-sm text-muted">The sign-in page on this device opens on this choice. You can always pick another one there.</p>
        <form action={setSignInWayAction} className="flex flex-wrap items-center gap-2">
          <select name="way" defaultValue={way} className="input w-56" aria-label="Preferred sign-in way">
            <option value="password">Password</option>
            <option value="email">Code by Email</option>
            <option value="sms">Code by Text</option>
          </select>
          <button className="btn-ghost">Save</button>
          {saved === "way" && <span className="text-sm font-semibold text-navy">Saved for this device.</span>}
        </form>
      </section>
      <section className="card p-5">
        <h2 className="mb-1 text-lg font-bold">{u?.passwordHash ? "Change Your Password" : "Set Your Password"}</h2>
        <p className="mb-4 text-sm text-muted">
          Sign in with your username, mobile number or email, and this password.{" "}
          {smsLoginActive() ? "You can also sign in with a texted code." : "Text codes aren't active yet (waiting on Twilio approval), so a password is the way to sign in for now."}
          {!u?.passwordHash && " For your first password, do this within 15 minutes of signing in."}
        </p>
        <PasswordForm hasPassword={Boolean(u?.passwordHash)} />
      </section>
      {appOn && (
        <section className="card mt-5 p-5" id="auth-app" data-auth-app={appState}>
          <h2 className="mb-1 text-lg font-bold">Authenticator App</h2>
          {appState === "on" ? (
            <>
              <p className="mb-3 text-sm text-muted">Set up. On the sign-in page, choose Authenticator App and type the 6-digit code your app shows.{app === "on" && <b className="ml-1 text-navy">Saved.</b>}</p>
              <form action={removeAuthAppAction}><button className="btn-ghost">Remove the Authenticator App</button></form>
            </>
          ) : pendingKey ? (
            <>
              <p className="mb-2 text-sm text-muted">In your authenticator app (Google Authenticator, Microsoft Authenticator or Authy), add an account and type this key, then type the 6-digit code the app shows to finish.</p>
              <p className="mb-2 break-all rounded-lg bg-bg p-3 font-mono text-lg font-bold tracking-wider" data-auth-app-key>{pendingKey.key.replace(/(.{4})/g, "$1 ").trim()}</p>
              <details className="mb-3 text-xs text-muted"><summary className="cursor-pointer">The App Link</summary><p className="mt-1 break-all font-mono">{pendingKey.uri}</p></details>
              <form action={confirmAuthAppAction} className="flex flex-wrap items-center gap-2">
                <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="input w-40 text-center tracking-[0.3em]" aria-label="6-digit code from the app" />
                <button className="btn-dark">Finish Setup</button>
                {app === "wrong" && <span className="text-sm font-semibold text-[#b3261e]">That code is not correct. Try the newest code.</span>}
              </form>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted">Sign in with a code from an app on your phone instead of a texted or emailed code.{app === "removed" && <b className="ml-1 text-navy">Removed.</b>}</p>
              <form action={startAuthAppAction}><button className="btn-ghost">Set up an Authenticator App</button></form>
            </>
          )}
        </section>
      )}
      <section className="card mt-5 p-5" id="devices" data-devices>
        <h2 className="mb-1 text-lg font-bold">Signed-in Devices</h2>
        <p className="mb-3 text-sm text-muted">
          You are signed in on {sessions.length} {sessions.length === 1 ? "device" : "devices"}. Tick &ldquo;Keep me signed in on this device for 30 days&rdquo; when you sign in on your own phone or computer; other devices sign out after 12 hours.
        </p>
        {others !== undefined && <p role="status" className="mb-3 text-sm font-semibold text-[#13895C]">Saved. {others === "0" ? "No other devices were signed in." : `Signed out ${others} other ${others === "1" ? "device" : "devices"}.`}</p>}
        <form action={signOutOtherDevicesAction}>
          <button className="btn-ghost">Sign Out All Other Devices</button>
        </form>
      </section>
    </div>
  );
}
