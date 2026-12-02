import { LIVE_PUBLIC_EMAIL, NEW_EMAIL_LIVE, NEW_PUBLIC_EMAIL } from "@/lib/config";

/** HELP uses the same email as the SMS Terms and Privacy Policy on the live site: info@ once NEW_EMAIL_LIVE, gmail until then. */
export const HELP_EMAIL = NEW_EMAIL_LIVE ? NEW_PUBLIC_EMAIL : LIVE_PUBLIC_EMAIL;
