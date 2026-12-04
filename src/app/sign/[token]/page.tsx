import { notFound } from "next/navigation";
import { firstParams } from "@/lib/filter-params";
import { PUBLIC_PHONE_DISPLAY } from "@/lib/config";
import { signOnlineAction } from "./actions";
import SignPad from "./SignPad";

export const dynamic = "force-dynamic";
// W2 (Dec 4, 2026): a private page opened only from the signing link; never indexed
export const metadata = { title: "Safety Rules · Hup Up Attractions", description: null, robots: { index: false, follow: false } };

/** W2: read and sign the safety rules (or any document made for the customer). Off or a wrong link: not found, as today. */
export default async function SignPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await params;
  const { m, done } = firstParams(await searchParams);
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const S = await import("@/lib/safety-rules");
  const words = S.signWords(s);
  if (!words) notFound();
  const D = await import("@/lib/sign-docs");
  const d = await D.docByToken(token);
  if (!d) notFound();
  const draw = S.safetyRules(s).draw;
  const open = d.status === "waiting" && !d.voidedAt;
  return (
    <main className="min-h-screen bg-bg px-4 py-8" data-sign={open ? "open" : done ? "done" : "closed"}>
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6">
        <h1 className="text-2xl font-bold">{words.heading}</h1>
        {!open ? (
          <p className="mt-3" role="status">{done ? words.done : words.closed.replace("{phone}", PUBLIC_PHONE_DISPLAY)}</p>
        ) : (
          <form action={signOnlineAction} className="mt-3">
            <input type="hidden" name="token" value={token} />
            <p>{words.intro}</p>
            {m && <p className="mt-3 rounded-lg bg-red-50 p-3 text-red-800" role="alert">{m}</p>}
            {d.sections.map((sec, i) => (
              <section key={i} className="mt-5">
                <h2 className="text-lg font-semibold">{sec.title}</h2>
                <p className="mt-1 whitespace-pre-line">{sec.body}</p>
                {sec.initials && (
                  <label className="mt-2 block text-sm">Initials <input name={`initials:${i}`} required maxLength={6} className="ml-2 w-20 rounded border px-2 py-1" /></label>
                )}
                {sec.required && (
                  <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name={`agree:${i}`} value="1" required /> {words.agree}</label>
                )}
              </section>
            ))}
            {d.fields.map((f) => (
              <label key={f.label} className="mt-4 block text-sm font-semibold">{f.label}<input name={`field:${f.label}`} required={f.required} maxLength={200} className="mt-1 block w-full rounded border px-3 py-2 font-normal" /></label>
            ))}
            <label className="mt-5 block text-sm font-semibold">{words.name}<input name="name" required minLength={2} maxLength={120} autoComplete="name" className="mt-1 block w-full rounded border px-3 py-2 font-normal" /></label>
            {draw !== "off" && <SignPad label={words.draw} clear={words.clear} required={draw === "required"} />}
            <label className="mt-4 flex items-center gap-2"><input type="checkbox" name="agreeAll" value="1" required /> {words.agree}</label>
            <button type="submit" className="mt-5 rounded-xl bg-navy px-6 py-3 font-bold text-white">{words.submit}</button>
          </form>
        )}
      </div>
    </main>
  );
}
