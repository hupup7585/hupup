# Phone recordings audit (read-only), Sun Nov 29, 2026, about 1 AM ET

Website session (`claude/bold-ride-b340xq`), item from the PHONE ONLY list (12:30 AM): does every slot in `src/lib/ivr/prompts.ts` have
text and a voice fallback? Read from the code at the live branch (d3d2089) plus this branch; no code changed. A slot with no
recording is spoken from its text by the phone's computer voice (the fallback), so every slot with text has one.
Approvals saved in Admin are in the database, which this check cannot read: a slot marked "waiting" below may already be
approved on Hotline prompts.

## Counts

- 506 slots: 493 spoken, 13 texts/emails; 2 shared pieces.
- Slots with no text: 0. So every spoken slot has the computer-voice fallback.
- Changing parts ({name}, {date}...) that differ from the slot's list: 0.
- "Shabbat", "Shabbos", "Sabbath" or "Motzi" in a spoken line: 0 (all say Shabbes / Mutze Shabbes).

## Findings

1. **17 slots marked waiting for approval in the code are reached by the phone.** A waiting slot never plays until
   Abraham approves it in Admin, so on these steps the caller hears nothing for that line (or the step goes on without it).
   Each needs either his approval on Hotline prompts or approved words. Who owns the words:

   | Slot | What | Where |
   |---|---|---|
   | `instr_balloons` | Instructions: jumping balloons | lib/ivr/flow.ts, lib/prompt-status.ts |
   | `instr_laser` | Instructions: laser tag | lib/prompt-recordings.ts |
   | `instr_paddle` | Instructions: paddle boats | lib/ivr/flow.ts, lib/prompt-status.ts |
   | `fri_only` | Friday only (after pound in box 150), NOT APPROVED yet (Abraham's draft, Nov 19) | lib/ivr/flow.ts |
   | `taken_size_down` | Item taken, key 1: the next size down | lib/ivr/flow.ts |
   | `taken_size_up` | Item taken, key 1: the next size up | lib/ivr/flow.ts |
   | `taken_day_before` | Item taken, key 2: the day before | lib/ivr/flow.ts |
   | `taken_day_after` | Item taken, key 2: also the day after | lib/ivr/flow.ts |
   | `taken_day_after_only` | Item taken, key 2: only the day after | lib/ivr/flow.ts |
   | `taken_nearest_before` | Item taken, key 2: the nearest date before | lib/ivr/flow.ts |
   | `taken_nearest_after` | Item taken, key 2: the nearest date after | lib/ivr/flow.ts |
   | `street_keys_intro` | Street keypad search - first four letters (draft) | lib/ivr/flow.ts |
   | `street_pick_item` | Street keypad search - one of several streets (draft) | lib/ivr/flow.ts |
   | `street_none` | Street keypad search - no street found (draft) | lib/ivr/flow.ts |
   | `ask_directions` | Ask for delivery directions (optional) | lib/ivr/flow.ts |
   | `address_not_found` | Address not found on the map | lib/ivr/flow.ts |
   | `phonepay_approved_join` | Box 148: confirmation and order updates by text (callers who did not agree to texts; draft) | lib/ivr/flow.ts |

   The item-taken lines (`taken_*`) are the main phone session's item-taken line work. The three instruction lines (key 2) wait
   for Abraham's scripts (plan, section 11). `fri_only` and `phonepay_approved_join` are listed as not approved in their labels.
2. **5 waiting slots are not used anywhere:** `nearest_date`, `cart_add_balls`, `directions_saved`, `phonepay_third_decline`, `phonepay_blocked`. No effect on calls.
3. **`cart_cleared` uses "Let's" but is not on the approved list for it.** Abraham's exact words (Nov 27, 12:01 AM): "Your cart has
   been cleared. It is now empty. Let's start shopping." `LETS_ALLOWED` in `src/lib/prompt-versions.ts` has only `cart_empty` and
   `field_unclear`, so if the Owner edits this line on Hotline prompts, Save is refused ("no short forms"). Fix: add `cart_cleared`
   to `LETS_ALLOWED` (Admin side; not changed here, read-only audit).
4. 63 approved slots are not referenced by any phone code (retired or kept for the record); no effect on calls.

## Not checked here

- Whether each slot has an uploaded recording (database, Admin > Recording library shows it).
- Whether the words of each recording match its text (Admin flags "Needs a new recording").
