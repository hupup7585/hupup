import InquiryPage, { inquiryMetadata } from "./InquiryPage";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return inquiryMetadata("contact");
}
/** New plan NP-W28: the contact inquiry form (off by default). */
export default function Contact() {
  return <InquiryPage kind="contact" />;
}
