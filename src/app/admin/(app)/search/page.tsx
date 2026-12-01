import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { searchEverything, searchHits } from "@/lib/search";
import { orderNumber } from "@/lib/orders";
import { formatPhone } from "@/lib/phone";
import { inboxWhen } from "@/lib/inbox-format";
import { StatusBadge } from "@/components/StatusBadge";
import DualDate from "@/components/DualDate";
import SearchBar from "@/components/SearchBar";
import { orderPath } from "@/lib/order-path";

export const dynamic = "force-dynamic";
export const metadata = { title: "Search · Hup Up Attractions", robots: { index: false } };

function Section({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  if (!n) return null;
  return (
    <section className="card mb-4 overflow-hidden" data-search-section={title}>
      <h2 className="border-b border-line bg-bg px-4 py-2 text-sm font-bold">{title} <span className="font-normal text-muted">({n})</span></h2>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}
const row = "flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm hover:bg-[#EAF3FC] sm:flex-nowrap";

/** Search everything (Abraham, Nov 15, 2026): orders, customers, emails (Owner), voicemails and calls. */
import { word } from "@/lib/customer-words";
import { getSettings } from "@/lib/settings";
import { SEARCH_KINDS, searchKindsOff, withoutOffKinds } from "@/lib/search-kinds";
import { saveSearchKindsAction } from "./kinds-actions";

import { callOutcomeName } from "@/lib/call-outcomes";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; kindsSaved?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names and search words in the Owner's words (Settings > Wording)
  const staff = await requireAdmin();
  const sp = await searchParams;
  const raw = sp.q;
  const q = (Array.isArray(raw) ? raw[0] : raw) ?? ""; // extra check HQ9: ?q=a&q=b used to crash the page
  // the kinds the Owner switched off are left out (settings plan, step 4)
  const off = searchKindsOff((await getSettings()).searchKindsOff);
  const r = withoutOffKinds(await searchEverything(q, { owner: staff.role === "owner" }), off);
  return (
    <div className="w-full">
      <SearchBar q={q} />
      {q.trim().length < 2 ? (
        <p className="text-muted">{word("search.tooShort")}</p>
      ) : searchHits(r) === 0 ? (
        <p className="text-muted" data-search-empty>{word("search.empty", { q })}</p>
      ) : (
        <>
          <Section title={word("search.orders")} n={r.orders.length}>
            {r.orders.map(({ order: o, name, phone }) => (
              <li key={o.id}><Link href={orderPath(o.id)} className={row}>
                <span className="w-32 shrink-0 font-bold">Order Number {orderNumber(o.id)}</span>
                <span className="min-w-0 flex-1 truncate">{name ?? "No name"}{phone ? ` · ${formatPhone(phone)}` : ""}{o.deliveryAddress ? ` · ${o.deliveryAddress}` : ""}</span>
                <span className="shrink-0 text-muted"><DualDate iso={o.eventDate} style="short" /></span>
                <StatusBadge status={o.status} paidCents={o.paidCents} />
              </Link></li>
            ))}
          </Section>
          <Section title={word("search.customers")} n={r.customers.length}>
            {r.customers.map((c) => (
              <li key={c.id}><Link href={`/admin/customers/${c.id}`} className={row}>
                <span className="w-48 shrink-0 truncate font-bold">{c.name ?? "Unknown caller"}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{[c.phone ? formatPhone(c.phone) : null, c.email, c.address].filter(Boolean).join(" · ")}</span>
              </Link></li>
            ))}
          </Section>
          <Section title={word("search.emails")} n={r.emails.length}>
            {r.emails.map((e) => (
              <li key={e.id}><Link href={`/admin/inbox/${e.id}`} className={row}>
                <span className={`w-48 shrink-0 truncate ${e.readAt ? "" : "font-bold"}`}>{e.fromName || e.fromAddress}</span>
                <span className="min-w-0 flex-1 truncate">{e.subject || "(no subject)"}</span>
                <span className="shrink-0 text-xs text-muted">{inboxWhen(e.receivedAt)}</span>
              </Link></li>
            ))}
          </Section>
          <Section title={word("search.voicemails")} n={r.voicemails.length}>
            {r.voicemails.map((v) => (
              <li key={v.id}><Link href="/admin/voicemail" className={row}>
                <span className="w-48 shrink-0 font-bold">{v.fromNumber ? formatPhone(v.fromNumber) : "Withheld Number"}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{v.transcription ?? `${v.durationSec} seconds`}</span>
                <span className="shrink-0 text-xs text-muted">{inboxWhen(v.createdAt)}</span>
              </Link></li>
            ))}
          </Section>
          <Section title={word("search.calls")} n={r.calls.length}>
            {r.calls.map((c) => (
              <li key={c.callSid}><Link href="/admin/calls" className={row}>
                <span className="w-48 shrink-0 font-bold">{c.fromNumber ? formatPhone(c.fromNumber) : "Withheld Number"}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{callOutcomeName(c.outcome)}</span>
                <span className="shrink-0 text-xs text-muted">{inboxWhen(c.startedAt)}</span>
              </Link></li>
            ))}
          </Section>
        </>
      )}
      {staff.role === "owner" && (
        /* Settings plan step 4 (Owner only): a tick per kind of result */
        <details className="card mt-6 p-4" data-search-kinds open={sp.kindsSaved === "1" || undefined}>
          <summary className="cursor-pointer font-bold">Kinds of Results{off.size ? ` (${off.size} Switched Off)` : ""}</summary>
          <p className="mt-1 text-sm text-muted">Tick the kinds you want to see when you search. An unticked kind is not shown (nothing is deleted).{sp.kindsSaved === "1" && <b className="ml-1 text-navy" data-kinds-saved>Saved.</b>}</p>
          <form action={saveSearchKindsAction} className="mt-3">
            <input type="hidden" name="q" value={q} />
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {SEARCH_KINDS.map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" name="kind" value={k} defaultChecked={!off.has(k)} data-search-kind={k} />
                  {word(`search.${k}`)}
                </label>
              ))}
            </div>
            <button className="btn mt-3" type="submit">Save Kinds of Results</button>
          </form>
        </details>
      )}
    </div>
  );
}
