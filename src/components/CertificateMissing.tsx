import { CERTIFICATE_MISSING } from "@/lib/tax-exempt-words";

/** Red "Certificate missing" (Abraham, Nov 26, 2026, 9:57 PM): a tax exempt order whose certificate file is not attached. */
export default function CertificateMissing({ o }: { o: { taxExempt?: boolean | null; exemptFileId?: number | null } | null | undefined }) {
  if (!o?.taxExempt || o.exemptFileId) return null;
  return (
    <span className="ml-1 inline-block rounded bg-[#C83A2F] px-2 py-0.5 text-xs font-bold text-white" data-certificate-missing>
      {CERTIFICATE_MISSING}
    </span>
  );
}
