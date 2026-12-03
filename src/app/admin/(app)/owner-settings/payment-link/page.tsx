import Link from "next/link";
import { and, desc, inArray } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import DualDate from "@/components/DualDate";
import { SubmitButton } from "@/components/staff/SubmitButton";
import { configDef } from "@/lib/config-registry";
import { unwrap } from "@/lib/config-versions";
import { getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { trustedMsg } from "@/lib/url-message";
import { addDays, todayISO } from "@/lib/dates";
import { resetFieldAction, saveFieldAction, undoFieldAction } from "../field-actions";

export const metadata = { title: "Payment link | Settings | Hup Up Attractions" };
export const dynamic = "force-dynamic";

const KEYS = ["payShabbesNotice", "payClosedNotice"] as const;
const BACK = "/admin/owner-settings/payment-link";

/** The coming Shabbes's closed window (Saturday noon, Eastern): what the payment link page shows then. */
async function shabbesPreview(now = new Date()) {
  const today = todayISO(now);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const sat = addDays(today, (6 - dow + 7) % 7);
  const noon = new Date(`${sat}T17:00:00Z`); // noon Eastern in winter, 1 PM in summer: inside Shabbes either way
  const { paymentsClosed } = await import("@/lib/payments-closed");
  return { sat, closed: await paymentsClosed(noon) };
}

/**
 * Settings > Payment link (Abraham, Nov 29, 2026, 12:05 AM: "Make sure also the payment link is editable in admin"):
 * the words the payment link page shows on Shabbes and on Yom Tov, with a preview of this week's times. Owner only.
 */
export default async function PaymentLinkSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; oks?: string; err?: string; errs?: string }> }) {
  await requireOwner("/admin/owner-settings/payment-link");
  const sp = await searchParams;
  const live = (await getSettings()) as Record<string, unknown>;
  const hist = await db.select().from(schema.configVersions).where(and(inArray(schema.configVersions.key, [...KEYS]), inArray(schema.configVersions.status, ["live", "replaced"]))).orderBy(desc(schema.configVersions.id)).limit(40);
  const users = new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers)).map((u) => [u.id, u.name]));
  const preview = await shabbesPreview();
  const ok = trustedMsg(sp.ok, sp.oks);
  const err = trustedMsg(sp.err, sp.errs);
  return (
    <div className="w-full">
      <p className="text-sm"><Link className="font-semibold text-navy underline" href="/admin/owner-settings">Settings</Link> › Payment link</p>
      <h1 className="text-2xl font-black sm:text-3xl">Payment Link</h1>
      <p className="mb-4 mt-1 text-muted">The words a customer sees on the payment link page while payments are closed. On Shabbos the link opens again when Shabbos ends and stays open for one hour; {"{start}"} and {"{end}"} are filled in with those two times, so they must stay in the words. A new line in the box starts a new line on the page. Save makes the words live at once; Undo last change goes back one change each time; Reset to original puts back the first words. Every change is kept in the history and the audit log.</p>
      {ok && <p className="mb-4 rounded-xl bg-mint/15 p-3 font-semibold text-[#13895C]">{ok}</p>}
      {err && <p className="mb-4 rounded-xl bg-[#FFE6E4] p-3 font-semibold text-[#C83A2F]">{err}</p>}
      <div className="grid gap-5 xl:grid-cols-[1fr_24rem]">
        <div className="grid gap-4">
          {KEYS.map((key) => {
            const def = configDef(key)!;
            const value = String(live[key] ?? "").replace(/\\n/g, "\n");
            const original = String((SETTING_DEFAULTS as Record<string, unknown>)[key] ?? "");
            const h = hist.filter((v) => v.key === key);
            return (
              <section key={key} className="card p-4" data-pay-setting={key}>
                <h2 className="font-bold">{def.label}</h2>
                {def.explain && <p className="text-sm text-muted">{def.explain.what} {def.explain.ifChanged}</p>}
                <form action={saveFieldAction} className="mt-2 grid gap-2">
                  <input type="hidden" name="key" value={key} />
                  <input type="hidden" name="back" value={BACK} />
                  <textarea name="value" rows={key === "payShabbesNotice" ? 5 : 2} defaultValue={value} required className="input" aria-label={def.label} />
                  <SubmitButton>Save</SubmitButton>
                </form>
                <div className="mt-2 flex flex-wrap gap-3 text-xs">
                  {h.length > 0 && (
                    <form action={undoFieldAction}><input type="hidden" name="key" value={key} /><input type="hidden" name="back" value={BACK} /><ConfirmSubmit message="Undo the last change? The words from before it come back now. Press again later to step back further." className="font-semibold text-navy underline">Undo Last Change</ConfirmSubmit></form>
                  )}
                  {value !== original && (
                    <form action={resetFieldAction}><input type="hidden" name="key" value={key} /><input type="hidden" name="back" value={BACK} /><ConfirmSubmit message="Reset to the original words?" className="font-semibold text-navy underline">Reset to Original</ConfirmSubmit></form>
                  )}
                </div>
                {h.length > 0 && (
                  <details className="mt-1 text-xs" data-pay-setting-history>
                    <summary className="cursor-pointer text-muted">History ({h.length})</summary>
                    <ul className="mt-1 grid gap-1">
                      {h.slice(0, 10).map((v) => (
                        <li key={v.id}><DualDate at={v.publishedAt ?? v.createdAt} /> · {v.publishedBy ? (users.get(v.publishedBy) ?? "Staff") : "Owner"} · “{String(unwrap(v.previous) ?? "")}” → “{String(unwrap(v.value) ?? "")}”</li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
        </div>
        <aside className="xl:sticky xl:top-4 xl:self-start" data-pay-preview>
          <h2 className="mb-2 font-bold">Preview: This Shabbos</h2>
          <p className="mb-2 text-sm text-muted">What a customer sees on <DualDate iso={preview.sat} />, with this week&rsquo;s times{preview.closed?.reopens ? "" : " (no Shabbos closing found for that day)"}.</p>
          <div className="rounded-2xl border-2 border-hu-deep bg-white p-5 text-hu-deep" data-pay-preview-box>
            {(preview.closed?.lines ?? []).map((l, n) => <p key={n} className="mb-2 last:mb-0">{l}</p>)}
          </div>
          {preview.closed?.reopens && preview.closed.until && (
            <p className="mt-2 text-xs text-muted">The link opens again <DualDate at={preview.closed.reopens} /> and closes <DualDate at={preview.closed.until} />.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
