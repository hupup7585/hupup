import { getSettings } from "@/lib/settings";
import { TEXTING_FEES_NOTES, loadRegistryStatus, statusWords, textingRegistryCheckOn } from "@/lib/texting-registry";

/** A52 / A53: texting registration status (live check behind a switch, Off) and the fees and fines note. Owner only. */
export default async function TextingRegistryCard() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const sid = process.env.TWILIO_MESSAGING_SERVICE_SID;
  const status = textingRegistryCheckOn(st) ? await loadRegistryStatus((await import("@/lib/twilio-client")).getTwilio() as never, sid) : null;
  return (
    <section className="card p-4 text-sm" data-texting-registry>
      <h2 className="mb-1 text-lg font-black">Texting Registration</h2>
      <p className="text-muted">{sid ? "The texting service is set up." : "The texting service is not set up yet (TWILIO_MESSAGING_SERVICE_SID)."}</p>
      {status === null ? (
        <p className="mt-1 text-muted">The Owner can turn on a live check in Settings, &ldquo;Texting Registration: Check Status&rdquo;.</p>
      ) : status.state === "ok" ? (
        <ul className="mt-1" data-registry-status>
          {status.campaigns.map((c) => (
            <li key={c.id}><b>{c.useCase || "Campaign"}:</b> {statusWords(c.status)}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1" data-registry-status>
          {status.state === "none_registered" ? "No campaign is registered on this texting service yet." : status.state === "no_service" ? "Nothing to check until the texting service is set up." : "Twilio did not answer. Try again later."}
        </p>
      )}
      <details className="mt-2" data-texting-fees>
        <summary className="cursor-pointer font-semibold text-navy">Carrier Fees and Fines</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          {TEXTING_FEES_NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
