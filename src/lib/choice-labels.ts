/*
 * The phone choice labels now live in Main's shared list (src/lib/choice-info.ts, Dec 3, 2026). These names stay so
 * older imports keep working.
 */
export { CHOICE_INFO as CHOICE_LABELS, choiceInfo as choiceLabel, type ChoiceInfo as ChoiceLabel } from "@/lib/choice-info";
