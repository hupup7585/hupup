import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { GUIDES } from "@/lib/guides.generated";

/**
 * Plan O30, O31, O64 (Dec 3, 2026): the incident plan, the outage guide and the safety switches, for the Owner and the
 * Secretary. The words come from docs/handover (generated into src/lib/guides.generated.ts). Staff only.
 */
const TITLES: Record<string, string> = { "incident-plan": "Incident Plan", "outage-guide": "Outage Guide", "safety-switches": "Safety Switches" };

/** A small Markdown reader: headings, lists and paragraphs; `code` and **bold** shown plainly. */
function Doc({ text }: { text: string }) {
  const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`} className="mb-3 list-disc space-y-1 pl-5 text-sm">{list.map((l, i) => <li key={i}>{plain(l)}</li>)}</ul>);
    list = [];
  };
  for (const line of text.split("\n").slice(1)) {
    if (/^- /.test(line)) list.push(line.slice(2));
    else if (/^\s{2,}\S/.test(line) && list.length) list[list.length - 1] += " " + line.trim();
    else {
      flush();
      if (/^#{2,} /.test(line)) blocks.push(<h3 key={`h${blocks.length}`} className="mb-1 mt-4 font-bold">{plain(line.replace(/^#+ /, ""))}</h3>);
      else if (line.trim()) blocks.push(<p key={`p${blocks.length}`} className="mb-2 text-sm">{plain(line)}</p>);
    }
  }
  flush();
  return <>{blocks}</>;
}

export default async function GuidesPage() {
  await requireStaff(["owner", "secretary"]);
  const backup = String(((await getSettings()) as unknown as Record<string, unknown>).incidentBackupContact ?? "").trim();
  return (
    <div className="w-full" data-guides>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl">Guides</h1>
      <p className="mb-5 text-muted">What to do when something goes wrong. Call Abraham first{backup ? <>; if Abraham cannot be reached, call <b data-incident-backup>{backup}</b></> : ""}.</p>
      {Object.entries(GUIDES).map(([id, text]) => (
        <section key={id} id={id} className="card mb-5 p-5" data-guide={id}>
          <h2 className="mb-2 text-lg font-bold">{TITLES[id] ?? id}</h2>
          <Doc text={text} />
        </section>
      ))}
    </div>
  );
}
