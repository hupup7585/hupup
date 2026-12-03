import { requireStaff } from "@/lib/auth";
import { REAUTH_MAX_TRIES, safeNext } from "@/lib/reauth";
import { confirmIdentityAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirm It's You | Hup Up Attractions" };

/** New plan EA-3 (reauthOn, Off): the password check before refunds, role changes and downloads. Staff only. */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ next?: string; e?: string }> }) {
  await requireStaff(["owner", "secretary", "delivery"]);
  const { next, e } = await searchParams;
  const back = safeNext(next);
  return (
    <div className="w-full max-w-md" data-confirm-identity>
      <h1 className="mb-2 text-2xl font-black">Confirm It&apos;s You</h1>
      <p className="mb-4 text-sm text-muted">This step protects refunds, role changes and downloads. Type your password (or your PIN), then you go back to where you were and do it again.</p>
      {e === "wrong" && <p className="mb-3 text-sm font-semibold" data-confirm-error>That isn&apos;t right. After {REAUTH_MAX_TRIES} wrong tries in 15 minutes you are signed out.</p>}
      {e === "nopw" && <p className="mb-3 text-sm font-semibold" data-confirm-error>You have no password or PIN yet. Sign out and sign in again with a code, then try again within a few minutes, or set a password under My Account.</p>}
      <form action={confirmIdentityAction} className="card grid gap-3 p-5">
        <input type="hidden" name="next" value={back} />
        <label className="block text-sm">
          <span className="label">Password or PIN</span>
          <input name="secret" type="password" autoComplete="current-password" required className="input" autoFocus />
        </label>
        <button className="btn-primary w-fit">Confirm</button>
      </form>
    </div>
  );
}
