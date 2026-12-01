import { requireAdmin } from "@/lib/auth";
import { CHECK_LABELS, REVIEW_INTERVAL_DAYS, complianceSnapshot, isOwnerSession } from "@/lib/compliance";
import { formatPhone } from "@/lib/phone";
import { CompleteReviewForm, ReportIssueForm } from "./Forms";
import { dualDateTime } from "@/lib/dual-date";
import { loadWords, word } from "@/lib/customer-words";

const fmt = (d: Date | null) => (d ? dualDateTime(d) : "never");

export const metadata = { title: "Compliance · Hup Up Attractions", robots: { index: false } };

/** SMS compliance monitoring (policy section 12). Review is Owner-only; any staff member can report an issue. */
export default async function CompliancePage() {
  const session = await requireAdmin();
  await loadWords(); // the page's words in the Owner's words (Settings > Wording, Compliance page words)
  const owner = await isOwnerSession(session.userId);
  if (!owner) {
    return (
      <div className="w-full">
        <h1 className="mb-1 text-2xl font-black sm:text-3xl">{word("compliance.reportTitle")}</h1>
        <p className="mb-5 text-muted">{word("compliance.reportHelp")}</p>
        <div className="card p-5"><ReportIssueForm /></div>
      </div>
    );
  }
  const s = await complianceSnapshot();
  return (
    <div className="w-full space-y-5">
      <div>
        <h1 className="mb-1 text-2xl font-black sm:text-3xl">{word("compliance.title")}</h1>
        <p className="text-muted">{word("compliance.intro", { days: s.days, interval: REVIEW_INTERVAL_DAYS })}</p>
      </div>

      <div className={`card p-5 ${s.reviewOverdue ? "border-2 border-coral" : ""}`}>
        <h2 className="mb-1 font-bold">{word("compliance.review")}</h2>
        <p className="mb-3 text-sm">Last review: <b>{fmt(s.lastReview)}</b>{s.reviewOverdue && <span className="ml-2 font-bold text-coral">Review due</span>}</p>
        <CompleteReviewForm />
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-bold">{word("compliance.checks")} {s.findings.length ? <span className="text-coral">({s.findings.length} to look at)</span> : <span className="text-[#13895C]">(no problems found)</span>}</h2>
        {s.findings.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr><th className="th">When</th><th className="th">Check</th><th className="th">Phone</th><th className="th">Detail</th></tr></thead>
            <tbody>{s.findings.slice(0, 100).map((f, i) => <tr key={i}><td className="td">{fmt(f.at)}</td><td className="td font-semibold">{CHECK_LABELS[f.check] ?? f.check}</td><td className="td">{formatPhone(f.phone)}</td><td className="td">{f.detail}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="mb-2 font-bold">{word("compliance.consent")}</h2>
          <ul className="space-y-1 text-sm">{Object.entries(s.consentCounts).map(([k, n]) => <li key={k}>{k.replace(":", " · ").replace("_", " ")}: <b>{n}</b></li>)}{!Object.keys(s.consentCounts).length && <li className="text-muted">None in this period.</li>}</ul>
          <p className="mt-3 text-sm">Staff entries and corrections: <b>{s.staffEntries.length}</b></p>
        </div>
        <div className="card p-5">
          <h2 className="mb-2 font-bold">{word("compliance.promos")}</h2>
          <p className="text-sm">Total: <b>{s.promoTotal}</b></p>
          <ul className="mt-1 space-y-1 text-sm">{Object.entries(s.promoByStatus).map(([k, n]) => <li key={k}>{k}: <b>{n}</b></li>)}</ul>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-bold">{word("compliance.optOuts", { count: s.optOuts.length })}</h2>
        <table className="w-full text-sm">
          <thead><tr><th className="th">When</th><th className="th">Phone</th><th className="th">Program</th><th className="th">How</th></tr></thead>
          <tbody>{s.optOuts.slice(0, 50).map((o) => <tr key={o.id}><td className="td">{fmt(o.createdAt)}</td><td className="td">{formatPhone(o.phone)}</td><td className="td">{o.scope}</td><td className="td">{o.keyword ?? o.source}</td></tr>)}</tbody>
        </table>
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-bold">{word("compliance.access")}</h2>
        <table className="w-full text-sm">
          <thead><tr><th className="th">Name</th><th className="th">Role</th><th className="th">Active</th><th className="th">Signed-in Sessions</th><th className="th">Latest Sign-in</th></tr></thead>
          <tbody>{s.users.map((u) => <tr key={u.id}><td className="td">{u.name}</td><td className="td">{u.role}</td><td className="td">{u.active ? "yes" : "no"}</td><td className="td">{u.activeSessions}</td><td className="td">{fmt(u.lastSignIn)}</td></tr>)}</tbody>
        </table>
        <p className="mt-2 text-sm text-muted">{word("compliance.accessHelp", { count: s.ownerLoginSessions })}</p>
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-bold">{word("compliance.issues", { count: s.issues.length })}</h2>
        <ul className="space-y-2 text-sm">{s.issues.map((i) => <li key={i.id}><b>{fmt(i.createdAt)}</b>: {String((i.after as { description?: string } | null)?.description ?? "")}</li>)}{!s.issues.length && <li className="text-muted">None reported.</li>}</ul>
        <h3 className="mb-2 mt-4 font-semibold">{word("compliance.newIssue")}</h3>
        <ReportIssueForm />
      </div>
    </div>
  );
}
