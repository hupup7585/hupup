import { word } from "@/lib/customer-words";

/** How a call ended (calls.outcome), with its badge colors on the Call log. */
export const CALL_OUTCOME_CLASS: Record<string, string> = {
  browsing: "bg-bg text-muted",
  carted: "bg-[#E5F3FF] text-[#1170C0]",
  checked_out: "bg-[#E3F8EF] text-[#13895C]",
  dropped: "bg-[#FFE6E4] text-[#C83A2F]",
  forwarded: "bg-[#FFF4D6] text-[#A87800]",
  voicemail: "bg-[#F1E8FF] text-[#6B3FB8]",
};

/** The outcome's name in the Owner's words (Settings > Wording, Call outcome names; call loadWords() first); an
 * outcome without a name shows its code with spaces. */
export function callOutcomeName(outcome: string): string {
  return outcome in CALL_OUTCOME_CLASS ? word(`outcome.${outcome}`) : outcome.replace(/_/g, " ");
}
