import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { GUIDES } from "@/lib/guides.generated";
import { GuideDoc } from "@/components/admin/GuideDoc";

/** New-plan item CR-B159 (Dec 3, 2026): the driver guide, for drivers too (they cannot open the other Admin screens). */
export default async function DriverGuidePage() {
  await requireStaff(["owner", "secretary", "delivery"]);
  return (
    <main className="mx-auto w-full max-w-2xl p-4" data-driver-guide>
      <h1 className="mb-3 text-2xl font-black">Driver Guide</h1>
      <div className="card p-5">
        <GuideDoc text={GUIDES["driver-guide"] ?? ""} />
      </div>
      <p className="mt-4 text-sm">
        <Link className="text-navy underline" href="/admin/deliveries">Back to Deliveries</Link>
      </p>
    </main>
  );
}
