import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { BUG_REPORT_ERRORS } from "@/lib/bug-reports";
import { reportProblemAction } from "./actions";

/** New-plan item A846 (Dec 3, 2026): Report a Problem, for every staff member, only while bugReportOn is on. */
export default async function ReportProblemPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; from?: string }> }) {
  const staff = await requireStaff(["owner", "secretary", "delivery"]);
  const sp = await searchParams;
  const on = ((await getSettings()) as unknown as Record<string, unknown>).bugReportOn === true;
  const back = staff.role === "delivery" ? "/admin/deliveries" : "/admin";
  return (
    <main className="mx-auto w-full max-w-xl p-4" data-report-problem>
      <h1 className="mb-1 text-2xl font-black">Report a Problem</h1>
      {!on ? (
        <p className="card p-5 text-sm text-muted">Reporting a problem here is off. Tell the Owner directly.</p>
      ) : (
        <>
          <p className="mb-4 text-muted">Something not working or looking wrong? Write what happened. The Owner gets it by email and it is listed in System Status.</p>
          {sp.ok && <p className="card mb-4 p-3 text-sm font-semibold text-[#1E6B3A]" role="status">Thank you. The Owner has your report.</p>}
          {sp.err && sp.err in BUG_REPORT_ERRORS && <p className="card mb-4 p-3 text-sm font-semibold text-[#B3261E]" role="alert">{BUG_REPORT_ERRORS[sp.err as keyof typeof BUG_REPORT_ERRORS]}</p>}
          <form action={reportProblemAction} className="card space-y-3 p-5">
            <label className="block text-sm font-semibold">
              Which Screen (Optional)
              <input name="where" defaultValue={sp.from ?? ""} maxLength={200} className="input mt-1" />
            </label>
            <label className="block text-sm font-semibold">
              What Happened
              <textarea name="what" required maxLength={2000} rows={5} className="input mt-1" />
            </label>
            <button className="btn-dark">Send Report</button>
          </form>
        </>
      )}
      <p className="mt-4 text-sm"><Link className="text-navy underline" href={back}>Back</Link></p>
    </main>
  );
}
