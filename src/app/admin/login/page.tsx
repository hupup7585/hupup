import { redirect } from "next/navigation";
import { currentStaff, emailLoginActive, hmac, homeFor, smsLoginActive } from "@/lib/auth";
import SecondStepForm from "./SecondStepForm";
import { cookies } from "next/headers";
import LoginForm, { SIGNIN_WAY_COOKIE, type SignInWay } from "./LoginForm";
import { GOOGLE_FAILED, GOOGLE_NOT_SET_UP, googleLoginActive } from "@/lib/google-login";

export const dynamic = "force-dynamic";
export const metadata = { title: "Staff sign-in · Hup Up Attractions", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const g = (await searchParams).google;
  const googleError = g === "not_set_up" ? GOOGLE_NOT_SET_UP : g === "failed" ? GOOGLE_FAILED : null;
  // A database error here must not crash the page; the form still shows and reports the problem on submit.
  const staff = await currentStaff().catch((e) => (console.error("[staff sign-in] session check failed:", e), null));
  if (staff) redirect(homeFor(staff.role));
  // O4: signed in with the first step, waiting for the authenticator-app code
  const waiting = await (await import("@/lib/second-step")).pendingSession(hmac).catch(() => null);
  if (waiting)
    return (
      <main className="grid min-h-screen place-items-center bg-navy px-4">
        <SecondStepForm />
      </main>
    );
  // O8: signed in, but the Secretary is not at an allowed internet address (adminIpAllowList)
  const blocked = await (async () => {
    const { getSession } = await import("@/lib/auth");
    const ses = await getSession().catch(() => null);
    if (!ses?.userId) return false;
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [u] = await db.select({ role: schema.adminUsers.role, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, ses.userId)).limit(1);
    return Boolean(u?.active) && !(await (await import("@/lib/ip-allow")).staffIpOk(u!.role));
  })().catch(() => false);
  if (blocked)
    return (
      <main className="grid min-h-screen place-items-center bg-navy px-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl" data-ip-blocked>
          <h1 className="mb-2 text-lg font-extrabold text-navy">Not Available Here</h1>
          <p className="text-sm text-muted">Admin can be used only from the internet connections the Owner allowed (for example the office). Please connect there, or ask the Owner.</p>
        </div>
      </main>
    );
  // The way last used (or chosen on My account) on this device; nothing about any account
  const saved = (await cookies()).get(SIGNIN_WAY_COOKIE)?.value;
  const initialWay: SignInWay = saved === "email" || saved === "sms" ? saved : "password";
  return (
    <main className="grid min-h-screen place-items-center bg-navy px-4">
      <LoginForm smsActive={smsLoginActive()} emailActive={emailLoginActive()} googleActive={googleLoginActive()} googleError={googleError} initialWay={initialWay} />
    </main>
  );
}
