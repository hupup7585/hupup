import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { CALLBACK_ID_CONNECTED, HOTLINE_CONNECTED, parseSharedNumbers, prettyNumber, usNumber } from "@/lib/business-numbers";
import NumbersForm from "./NumbersForm";

export const metadata = { title: "Business Numbers | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

/** Item 65 (new plan, Abraham, Dec 2, 2026): the business's numbers, each from a field, and the shared numbers. Owner only. */
export default async function BusinessNumbersPage() {
  await requireOwner("/admin/owner-settings/business-numbers");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const show = (k: string) => {
    const n = usNumber(st[k]);
    return n ? prettyNumber(n) : "";
  };
  const notConnected = [...(HOTLINE_CONNECTED ? [] : ["hotline"]), ...(CALLBACK_ID_CONNECTED ? [] : ["callbackCallerId"])];
  return (
    <div className="w-full max-w-3xl">
      <p className="text-sm">
        <Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Staff and Logins
      </p>
      <h1 className="text-2xl font-black sm:text-3xl">Business Numbers</h1>
      <p className="mb-4 mt-1 text-muted">Each number the business uses, in one place. Blank uses today&rsquo;s number.</p>
      <NumbersForm
        initial={{ hotline: show("businessHotline"), infoAlertPhone: show("infoAlertPhone"), callbackCallerId: show("callbackCallerId"), shared: parseSharedNumbers(st.sharedNumbers).map((r) => ({ label: r.label, number: prettyNumber(r.number) })) }}
        notConnected={notConnected}
      />
    </div>
  );
}
