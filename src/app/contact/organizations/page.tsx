import InquiryPage, { inquiryMetadata } from "../InquiryPage";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return inquiryMetadata("organization");
}
/** New plan NP-W33: schools, corporate and organizations inquiry form (off by default). */
export default function Organizations() {
  return <InquiryPage kind="organization" />;
}
