import { redirect } from "next/navigation";
import { getSession, homeFor } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import TwoStepForm from "./TwoStepForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Two-step sign-in · Hup Up Attractions", robots: { index: false } };

/**
 * New plan WF-13-8 (Website-First p.9, Dec 3, 2026): the second step after the password, code or Google, while the
 * switch "Two-step sign-in" is on. First time: set up an authenticator app (any free one, for example Google
 * Authenticator or Microsoft Authenticator). Staff-only page.
 */
export default async function TwoStepPage() {
  const s = await getSession();
  if (!s?.userId || !s.twoStepState) redirect("/admin/login");
  const [u] = await db.select({ role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.id, s.userId)).limit(1);
  const home = homeFor(u?.role ?? "secretary");
  const mode = s.twoStepState === "setup" ? "setup" : "verify";
  const setup = mode === "setup" ? await (await import("@/lib/two-step")).startSetup(s.id) : null;
  return (
    <main className="grid min-h-screen place-items-center bg-navy px-4">
      <div className="card w-full max-w-md p-6" data-two-step={mode}>
        <h1 className="text-2xl font-black">{mode === "setup" ? "Set Up Two-Step Sign-in" : "Two-Step Sign-in"}</h1>
        {mode === "setup" && setup?.ok ? (
          <div className="mt-2 space-y-2 text-sm">
            <p>Hup Up Attractions asks for a second step when you sign in. Set it up once on your phone:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open a free authenticator app (for example Google Authenticator or Microsoft Authenticator).</li>
              <li>Add an account by typing this key, or open the link on your phone:</li>
            </ol>
            <p className="break-all rounded bg-bg p-2 font-mono text-base tracking-wider" data-two-step-key>{setup.secret?.match(/.{1,4}/g)?.join(" ")}</p>
            <p><a href={setup.url} className="underline">Open in the Authenticator App</a></p>
            <p>3. Enter the 6 numbers the app shows.</p>
          </div>
        ) : (
          <p className="mt-2 text-sm">Enter the 6 numbers your authenticator app shows for Hup Up Attractions.</p>
        )}
        <div className="mt-4">{mode === "setup" && !setup?.ok ? <p className="text-sm">{setup?.message}</p> : <TwoStepForm mode={mode} home={home} />}</div>
        <p className="mt-4 text-center text-xs"><a href="/admin/login" className="underline">Back to Sign-in</a></p>
      </div>
    </main>
  );
}
