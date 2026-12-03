import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { websiteSettings as getSettings } from "@/lib/setting-options"; // deep check addendum: Website channel rules
import { sendCodeAction, signOutAction, updateAddressAction, verifyCodeAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Bookings | Hup Up Attractions", description: "See your bookings, balances and invoices with Hup Up Attractions.", robots: { index: false, follow: false } };

const money = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;

/**
 * Deep check A-21: the customer account page. Not found unless the Owner turned it on and approved its words. The
 * words below are a draft for Abraham's approval (listed in the report).
 */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ step?: string; phone?: string; saved?: string }> }) {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const acct = await import("@/lib/customer-account");
  if (!acct.accountOn(st)) notFound();
  const sp = await searchParams;
  const id = acct.readAccountToken((await cookies()).get(acct.ACCOUNT_COOKIE)?.value);
  const data = id ? await acct.accountData(id) : null;
  if (!data) {
    const askCode = sp.step === "code" || sp.step === "wrong";
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-2xl font-black">My Bookings</h1>
        {!askCode ? (
          <form action={sendCodeAction} className="mt-4 space-y-3" data-account-phone>
            <label className="block"><span className="label">Phone Number</span><input name="phone" type="tel" required className="input" defaultValue={sp.phone ?? ""} /></label>
            {sp.step === "phone" && <p className="text-sm text-coral">Please check the phone number.</p>}
            {sp.step === "wait" && <p className="text-sm text-coral">Too many codes were sent. Please try again in an hour.</p>}
            <button className="btn-dark">Text Me a Code</button>
          </form>
        ) : (
          <form action={verifyCodeAction} className="mt-4 space-y-3" data-account-code>
            <input type="hidden" name="phone" value={sp.phone ?? ""} />
            <p className="text-sm">If this number has bookings with us, we texted it a code.</p>
            <label className="block"><span className="label">Code</span><input name="code" inputMode="numeric" autoComplete="one-time-code" required className="input" /></label>
            {sp.step === "wrong" && <p className="text-sm text-coral">That code did not work. Please try again.</p>}
            <button className="btn-dark">Sign In</button>
          </form>
        )}
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black">My Bookings</h1>
        <form action={signOutAction}><button className="btn-ghost">Sign Out</button></form>
      </div>
      <section data-account-orders>
        {!data.orders.length && <p>No bookings yet.</p>}
        <ul className="space-y-3">
          {data.orders.map((o) => (
            <li key={o.id} className="card p-4" data-account-order={o.id}>
              <div className="font-bold">Order Number {1000 + o.id}</div>
              <div className="text-sm">{o.eventDate}{o.pickupDate && o.pickupDate !== o.eventDate ? ` to ${o.pickupDate}` : ""}</div>
              <div className="text-sm">Total {money(o.totalCents)} · Paid {money(o.paidCents)}{o.dueCents > 0 ? ` · Balance ${money(o.dueCents)}` : ""}</div>
              {o.payLink && <a className="btn-dark mt-2 inline-block" href={o.payLink}>Pay the Balance</a>}
            </li>
          ))}
        </ul>
      </section>
      {data.invoices.length > 0 && (
        <section data-account-invoices>
          <h2 className="text-xl font-black">Invoices and Receipts</h2>
          <ul className="mt-2 list-disc pl-5">{data.invoices.map((i) => <li key={i.id}><a className="underline" href={i.link}>Invoice {i.number ?? i.id}</a> ({i.issueDate})</li>)}</ul>
        </section>
      )}
      <section>
        <h2 className="text-xl font-black">Delivery Address</h2>
        <form action={updateAddressAction} className="mt-2 space-y-2" data-account-address>
          <input name="address" className="input" defaultValue={data.customer.address ?? ""} required />
          {sp.saved === "1" && <p className="text-sm text-navy">Saved.</p>}
          {sp.saved === "0" && <p className="text-sm text-coral">Please check the address.</p>}
          <button className="btn-ghost">Save Address</button>
        </form>
      </section>
    </main>
  );
}
