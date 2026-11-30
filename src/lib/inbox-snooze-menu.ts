import { word } from "@/lib/customer-words";
import { snoozeOptions } from "@/lib/inbox-folders";

/** The snooze menu (heading and choices) in the Owner's words (Settings > Wording, Inbox words); call loadWords() first. */
export function snoozeMenu(): { title: string; choices: [string, string][] } {
  return { title: word("inbox.snoozeTitle"), choices: snoozeOptions().map((o) => [o.key, o.label]) };
}
