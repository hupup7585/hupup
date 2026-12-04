import { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
import { promptRecordingLink } from "@/lib/signed-link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { pluralName, wordSlotsFor } from "@/lib/spoken-words";
import { flagPlayback, type FlagForPlay } from "@/lib/recording-flag-play";

/**
 * Every sentence the hotline speaks. Defaults are warm, upbeat and short.
 * Plain text only (Google Chirp3-HD voices don't support SSML) — punctuation creates the pauses.
 * Each prompt can be overridden from /admin/phone/prompts. {placeholders} are filled at runtime.
 */
export type PromptDef = {
  label: string;
  group: string;
  text: string;
  vars?: string[];
  /** Always spoken from the text (never an uploaded recording), so the stored consent language is exactly what was heard. */
  textOnly?: boolean;
  /** Wording not yet approved by Abraham: shows "Waiting for approval" in Admin and never plays on the phone line. */
  pending?: boolean;
  /** A text or email the phone system sends (not spoken): longer, can have new lines, no recording. */
  message?: boolean;
  /** A spoken prompt of several lines (the main menu): one line per sentence, new lines allowed, up to 1,200 characters. */
  lines?: boolean;
  /** Put together only from recordings of other slots (pieces and shared pieces), never its own recording. */
  parts?: string[];
};

/**
 * Shared pieces (Abraham, Nov 22, 2026): one recording used inside several lines ("for" in box 17, box 18 and box 25;
 * "one, item" for a cart with one item). Listed once in Admin, under their own key.
 */
export const SHARED_PIECES: { key: string; group: string; label: string; text: string }[] = [
  { key: "piece:for", group: "Date & quantity", label: "Shared piece: for (box 17, box 18 and box 25)", text: "for" },
  { key: "piece:one_item", group: "Cart", label: "Cart - one item", text: "one, item" },
];
/** A line's own piece that plays a shared piece instead (the slot is listed once, under the shared key). */
export const PIECE_ALIAS: Record<string, string> = {
  // Abraham, Nov 30, 2026, 1:19 PM ET: the item-taken lines end with one of two shared recordings
  "taken_smaller#2": "taken_choose_press1",
  "taken_larger_only#2": "taken_choose_press1",
  "taken_larger_after#2": "taken_choose_press2",
  // Abraham, Nov 30, 2026, 12:52 PM ET: box 149's plain line shares box 149's last two pieces (the pickup date and time)
  "fri_mutze_price_plain#2": "fri_mutze_price#2",
  "fri_mutze_price_plain#3": "fri_mutze_price#3",
  // Abraham, Nov 30, 2026, 10:24 PM ET: a full-price line shares its last piece ("press 9.") with the "only" line
  "ocean_200_full#2": "ocean_200#2",
  "ocean_500_full#2": "ocean_500#2",
  "ocean_700_full#2": "ocean_700#2",
  "lset_nomaze_second_6_full#2": "lset_nomaze_second_6#2",
  "lset_nomaze_second_4_full#2": "lset_nomaze_second_4#2",
  "lset_nomaze_third_6_full#2": "lset_nomaze_third_6#2",
  "lset_nomaze_third_4_full#2": "lset_nomaze_third_4#2",
  "lset_nomaze_second_no6_full#2": "lset_nomaze_second_no6#2",
  "lset_nomaze_second_no4_full#2": "lset_nomaze_second_no4#2",
  "lset_nomaze_third_no6_full#2": "lset_nomaze_third_no6#2",
  "lset_nomaze_third_no4_full#2": "lset_nomaze_third_no4#2",
  "lset_maze_second_6_full#2": "lset_maze_second_6#2",
  "lset_maze_second_4_full#2": "lset_maze_second_4#2",
  "lset_maze_third_6_full#2": "lset_maze_third_6#2",
  "lset_maze_third_4_full#2": "lset_maze_third_4#2",
  "lset_maze_second_no6_full#2": "lset_maze_second_no6#2",
  "lset_maze_second_no4_full#2": "lset_maze_second_no4#2",
  "lset_maze_third_no6_full#2": "lset_maze_third_no6#2",
  "lset_maze_third_no4_full#2": "lset_maze_third_no4#2",
  // P18 (Abraham, Dec 3, 2026, 9:52 PM ET, exact words; Hark recorded in Puck): the Yom Tov cut-off line for each weekday
  // is piece a (that weekday, ending "... night, at"), the time spoken from the number recordings, then piece b
  // Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET): each fixed part of a line is its own slot
  "it_line07#1": "it_l07a",
  "it_line07#2": "it_l07b",
  "it_line08#1": "it_l08a",
  "it_line08#2": "it_l08b",
  "it_line08#3": "it_l08c",
  "it_line09#1": "it_l09a",
  "it_line09#2": "it_l09b",
  "it_line09#3": "it_l09c",
  "it_line10#1": "it_l10a",
  "it_line10#2": "it_l10b",
  "it_line11#1": "it_l11a",
  "it_line11#2": "it_l11b",
  "it_line12#1": "it_l12a",
  "it_line12#2": "it_l12b",
  "it_line15#1": "it_l15a",
  "it_line15#2": "it_l15b",
  "it_line15#3": "it_l15c",
  "it_line16_a#1": "it_l15a",
  "it_line16_a#2": "it_l16a",
  "it_line16_a#3": "it_l16b",
  "it_line16_note#1": "it_l16a",
  "it_line16_note#2": "it_l16b",
  "it_line16_b#1": "it_l15b",
  "it_line16_b#2": "it_l15c",
  "it_line17#1": "it_l17",
  // P21 weekend special line (Dec 3, 2026, 10:59 PM ET)
  "thusun_weekend#1": "ws_a",
  "thusun_weekend#2": "ws_b",
  "thusun_weekend#3": "ws_c",
  // P23 key 5 order lines (Dec 3, 2026, 10:57 PM ET)
  "key5_order_paid#1": "oi_a",
  "key5_order_paid#2": "oi_b",
  "key5_order_paid#3": "oi_e",
  "key5_order_paid#4": "oi_f",
  "key5_order_balance#1": "oi_a",
  "key5_order_balance#2": "oi_c",
  "key5_order_balance#3": "oi_d",
  "key5_order_balance#4": "oi_e",
  "key5_order_balance#5": "oi_f",
  "yomtov_cutoff_saved_sunday#1": "yomtov_cutoff_saved_a_sunday",
  "yomtov_cutoff_saved_sunday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_monday#1": "yomtov_cutoff_saved_a_monday",
  "yomtov_cutoff_saved_monday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_tuesday#1": "yomtov_cutoff_saved_a_tuesday",
  "yomtov_cutoff_saved_tuesday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_wednesday#1": "yomtov_cutoff_saved_a_wednesday",
  "yomtov_cutoff_saved_wednesday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_thursday#1": "yomtov_cutoff_saved_a_thursday",
  "yomtov_cutoff_saved_thursday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_friday#1": "yomtov_cutoff_saved_a_friday",
  "yomtov_cutoff_saved_friday#2": "yomtov_cutoff_saved_b",
  "yomtov_cutoff_saved_saturday#1": "yomtov_cutoff_saved_a_saturday",
  "yomtov_cutoff_saved_saturday#2": "yomtov_cutoff_saved_b",
  // Shabbes cut-off (Abraham y, Nov 27, 2026, 10:33 AM ET): its two pieces are the slots shabbes_cutoff_part1 and part2
  "shabbes_cutoff_saved#1": "shabbes_cutoff_part1",
  "shabbes_cutoff_saved#2": "shabbes_cutoff_part2",
  // Shabbos / Yom Tov closing line (Abraham, Dec 1, 2026, 11:35-11:46 PM ET, approved, exact): its pieces are Hark's
  // slots closing_p1, closing_p2_at, closing_p3 and closing_p4 (yt_closing_* for Yom Tov), with the date and the end
  // time between them from the existing date and time recordings
  "closing_line#1": "closing_p1",
  "closing_line#2": "closing_p2_at",
  "closing_line#3": "closing_p3",
  "closing_line#4": "closing_p4",
  "yt_closing_line#1": "yt_closing_p1",
  "yt_closing_line#2": "yt_closing_p2_at",
  "yt_closing_line#3": "yt_closing_p3",
  "yt_closing_line#4": "yt_closing_p4",
  "closed_day_intro#2": "piece:for",
  "box18_book#2": "piece:for",
  // The address-saved line for 2 and 3+ items (Abraham, Nov 27, 2026, 1:15 AM): the same opening pieces as the 1-item
  // line; "for the first item, and" is one recording for both
  "addr_saved_price_two#1": "addr_saved_price#1",
  "addr_saved_price_two#2": "addr_saved_price#2",
  "addr_saved_price_more#1": "addr_saved_price#1",
  "addr_saved_price_more#2": "addr_saved_price#2",
  "addr_saved_price_more#3": "addr_saved_price_two#3",
};

/**
 * Whole menus (Abraham, Nov 26, 2026): one recording for a menu's fixed lines, in this order ("star" = the shared
 * go-back line). It plays instead of the separate lines once a recording is chosen for its slot (whole_<id>) and the
 * menu's lines that call are exactly these; dates, prices, names and totals still play on their own. The separate
 * line slots stay as they are.
 */
export const MENU_COMBOS: Record<string, readonly string[]> = {
  "instr_menu": [
    "instr_menu",
    "star"
  ],
  "attraction_choice": [
    "attraction_choice",
    "star"
  ],
  "catalog_menu": [
    "catalog_menu",
    "star"
  ],
  "text_which": [
    "text_which",
    "star"
  ],
  "catalog_ending": [
    "catalog_ending",
    "star"
  ],
  "box108a_ask": [
    "box108a_ask",
    "star"
  ],
  "catalog_emailed": [
    "catalog_emailed",
    "pause",
    "catalog_back_to_menu",
    "pause",
    "catalog_bye"
  ],
  "cart_key": [
    "cart_key",
    "star"
  ],
  "book_r2": [
    "book_r2",
    "cart_key",
    "star"
  ],
  "product_options": [
    "product_options",
    "cart_key",
    "star"
  ],
  "book_date_prompt": [
    "book_date_prompt",
    "star"
  ],
  "closed_book_it": [
    "closed_book_it",
    "closed_pick_another",
    "star"
  ],
  "box18_other_date": [
    "box18_other_date",
    "star"
  ],
  "stay_on_line": [
    "stay_on_line",
    "star"
  ],
  "skip_pound": [
    "skip_pound",
    "star"
  ],
  "ocean_200": [
    "ocean_200",
    "ocean_500",
    "ocean_700",
    "star"
  ],
  "remove_enter": [
    "remove_enter",
    "star"
  ],
  "lookup_intro": [
    "lookup_intro",
    "lookup_options",
    "star"
  ],
  "lookup_phone_enter": [
    "lookup_phone_enter",
    "pound_done",
    "star"
  ],
  "addr_house": [
    "addr_house",
    "pound_done",
    "star"
  ],
  "addr_unit_ask": [
    "addr_unit_ask",
    "star"
  ],
  "addr_unit": [
    "addr_unit",
    "pound_done",
    "star"
  ],
  "addr_zip": [
    "addr_zip",
    "star"
  ],
  "addr_street_menu": [
    "addr_street_menu",
    "star"
  ],
  "addr_outside": [
    "addr_outside",
    "star"
  ],
  "promo_ask": [
    "promo_ask",
    "pause",
    "skip_pound"
  ],
  "book": [
    "book_r1",
    "book_orders_only",
    "book_r3a",
    "book_r2",
    "book_r3b",
    "star"
  ],
  "book_again": [
    "book_r1",
    "book_r3a",
    "book_r2",
    "book_r3b",
    "star"
  ],
  "after_hours_closed": [
    "after_hours_closed",
    "after_hours_auto",
    "after_hours_message"
  ],
  "hours": [
    "key7_cs_hours",
    "delivery_charges"
  ]
};

export const PROMPTS = {
  // Key 7 combined recording (new plan 3I, Dec 2, 2026): the customer service hours and the delivery charges as one
  // recording. Plays only once a recording is chosen and only while it still matches those two lines; otherwise key 7
  // plays its separate lines exactly as today. Nothing is turned on.
  whole_hours: { group: "Whole menus (one recording each)", label: "Whole menu: Key 7 (the hours and the delivery charges as one recording; plays only once a recording is chosen)", text: "Our customer service is open Sunday through Thursday, from 11 AM to 2 PM, and at night from 7:30 PM to 10:30 PM. Friday, from 10:30 AM till chatzos. Delivery charges, one charge per order: Bounce houses: $10 in Kiryas Joel, $15 outside Kiryas Joel. Laser tag: $15 in Kiryas Joel, $20 outside Kiryas Joel. Paddle boats: $10 in Kiryas Joel, $15 outside, plus $5 for each extra boat. Ocean balls: free delivery. Orders with laser tag pay the laser tag price." },
  whole_instr_menu: { group: "Whole menus (one recording each)", label: "Whole menu: Key 2 menu (instructions) (plays instead of its separate lines once a recording is chosen)", text: "For jumping balloon instructions, press 1. For laser tag, press 2. For paddle boats, press 3. To go back, press star." },
  whole_attraction_choice: { group: "Whole menus (one recording each)", label: "Whole menu: Key 6 menu (learn about our rentals) (plays instead of its separate lines once a recording is chosen)", text: "For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3. To go back, press star." },
  whole_catalog_menu: { group: "Whole menus (one recording each)", label: "Whole menu: Key 8 catalog menu (plays instead of its separate lines once a recording is chosen)", text: "To receive our catalog by text, press 1. To get it by email, press 2. To go back, press star." },
  whole_text_which: { group: "Whole menus (one recording each)", label: "Whole menu: Which number to text (plays instead of its separate lines once a recording is chosen)", text: "To text it to the number you are calling from, press 1. To enter a different number, press 2. To go back, press star." },
  whole_catalog_ending: { group: "Whole menus (one recording each)", label: "Whole menu: Catalog sent: ending menu (plays instead of its separate lines once a recording is chosen)", text: "Now choose the ending. For at gmail dot com, press 1. For at outlook dot com, press 2. For at yahoo dot com, press 3. For at icloud dot com, press 4. For a different ending, press 5. To go back, press star." },
  whole_box108a_ask: { group: "Whole menus (one recording each)", label: "Whole menu: Box 108a: save the email (plays instead of its separate lines once a recording is chosen)", text: "To save this email address with your phone number, press 1. To skip, press pound. To go back, press star." },
  whole_catalog_emailed: { group: "Whole menus (one recording each)", label: "Whole menu: Box 109: catalog emailed, ending (plays instead of its separate lines once a recording is chosen)", text: "We have just emailed you our catalog! Please check your inbox to explore a wide variety of attractions and endless fun for your entire family. If you do not see it, kindly check your spam or junk folder. To go back to the main menu, press star. Thank you for calling Hup Up Attractions! Bye for now!" },
  whole_cart_key: { group: "Whole menus (one recording each)", label: "Whole menu: Shared ending: shopping cart (0) and go back (star), after item lists and offers (plays instead of its separate lines once a recording is chosen)", text: "To go to your shopping cart, press 0. To go back, press star." },
  whole_book_r2: { group: "Whole menus (one recording each)", label: "Whole menu: Box 12a: the categories menu (plays instead of its separate lines once a recording is chosen)", text: "For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3. To go to your shopping cart, press 0. To go back, press star." },
  whole_product_options: { group: "Whole menus (one recording each)", label: "Whole menu: An item's menu (plays instead of its separate lines once a recording is chosen)", text: "To hear more about it, press 1. To add it to your cart, press 2. To go to your shopping cart, press 0. To go back, press star." },
  whole_book_date_prompt: { group: "Whole menus (one recording each)", label: "Whole menu: The date prompt (plays instead of its separate lines once a recording is chosen)", text: "Using your keypad, please enter your event date: two digits for the month, then two digits for the day. For example, for March fifth, press 0, 3, 0, 5. To go back, press star." },
  whole_closed_book_it: { group: "Whole menus (one recording each)", label: "Whole menu: Box 17: closed day options (plays instead of its separate lines once a recording is chosen)", text: "To book it, press 1. To pick another date, press 2. To go back, press star." },
  whole_box18_other_date: { group: "Whole menus (one recording each)", label: "Whole menu: Box 18: other date and go back (plays instead of its separate lines once a recording is chosen)", text: "To choose a different date, press 3. To go back, press star." },
  whole_stay_on_line: { group: "Whole menus (one recording each)", label: "Whole menu: Laser gun sets: stay on the line and go back (plays instead of its separate lines once a recording is chosen)", text: "Otherwise, stay on the line. To go back, press star." },
  whole_skip_pound: { group: "Whole menus (one recording each)", label: "Whole menu: Laser packs: skip and go back (plays instead of its separate lines once a recording is chosen)", text: "To skip, press pound. To go back, press star." },
  whole_ocean_200: { group: "Whole menus (one recording each)", label: "Whole menu: Ocean balls amounts menu (plays instead of its separate lines once a recording is chosen)", text: "To add 200 balls for $10, press 1. To add 500 balls for $15, press 2. To add 700 balls for $20, press 3. To go back, press star." },
  whole_remove_enter: { group: "Whole menus (one recording each)", label: "Whole menu: Remove an item: how many (plays instead of its separate lines once a recording is chosen)", text: "Using your keypad, please enter the amount you would like to remove. To go back, press star." },
  whole_lookup_intro: { group: "Whole menus (one recording each)", label: "Whole menu: Address lookup menu (plays instead of its separate lines once a recording is chosen)", text: "Next, we need the delivery address. To look it up with the number you are calling from, press 1. To look it up with a different phone number, press 2. To enter the address manually, press 3. To go back, press star." },
  whole_lookup_phone_enter: { group: "Whole menus (one recording each)", label: "Whole menu: Lookup: enter the phone number (plays instead of its separate lines once a recording is chosen)", text: "Please enter a 10-digit phone number, starting with the area code. When you are done, press pound. To go back, press star." },
  whole_addr_house: { group: "Whole menus (one recording each)", label: "Whole menu: Address: house number (plays instead of its separate lines once a recording is chosen)", text: "Now, with your keypad, please enter the house number. When you are done, press pound. To go back, press star." },
  whole_addr_unit_ask: { group: "Whole menus (one recording each)", label: "Whole menu: Address: unit question (plays instead of its separate lines once a recording is chosen)", text: "If this address has a unit number, press 1. If not, press 2. To go back, press star." },
  whole_addr_unit: { group: "Whole menus (one recording each)", label: "Whole menu: Address: unit number (plays instead of its separate lines once a recording is chosen)", text: "Thanks, with your keypad, please enter the unit number. When you are done, press pound. To go back, press star." },
  whole_addr_zip: { group: "Whole menus (one recording each)", label: "Whole menu: Address: zip menu (plays instead of its separate lines once a recording is chosen)", text: "For Monroe, New York, one zero nine five zero, press 1. For Highland Mills, New York, one zero nine three zero, press 2. For Chester, New York, one zero nine one eight, press 3. For Washingtonville, New York, one zero nine nine two, press 4. For Central Valley, New York, one zero nine one seven, press 5. For Harriman, New York, one zero nine two six, press 6. To enter a different zip code, press 7. To go back, press star." },
  whole_addr_street_menu: { group: "Whole menus (one recording each)", label: "Whole menu: Address: street menu (plays instead of its separate lines once a recording is chosen)", text: "To search for the street name by voice, press 1. To search it with your keypad, press 2. To go back, press star." },
  whole_addr_outside: { group: "Whole menus (one recording each)", label: "Whole menu: Address outside the area (plays instead of its separate lines once a recording is chosen)", text: "We are sorry, we do not deliver to this area. We deliver only in Orange County, New York. To enter a different zip code, press 1. To go back, press star." },
  whole_promo_ask: { group: "Whole menus (one recording each)", label: "Whole menu: Promotional texts question (plays instead of its separate lines once a recording is chosen)", text: "To get seasonal offers, discounts, and deals by text, up to 5 a year, press 1. To skip, press pound." },
  whole_book: { group: "Whole menus (one recording each)", label: "Whole menu: Bookings menu (first time) (plays instead of its separate lines once a recording is chosen)", text: "To receive our catalog by text or email, press 8. The fastest way to place an order is with our easy automated system. For information or questions, press 0 for customer service. For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3. For schools, corporate events, and organizational bookings, press 9. To go back, press star." },
  whole_book_again: { group: "Whole menus (one recording each)", label: "Whole menu: Bookings menu (coming back, without line 1b) (plays instead of its separate lines once a recording is chosen)", text: "To receive our catalog by text or email, press 8. For information or questions, press 0 for customer service. For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3. For schools, corporate events, and organizational bookings, press 9. To go back, press star." },
  whole_after_hours_closed: { group: "Whole menus (one recording each)", label: "Whole menu: Bookings key 0 after hours (lines 1, 3, 4) (plays instead of its separate lines once a recording is chosen)", text: "Our customer service is currently closed. For the best availability and fastest booking, please use our easy automated system to ensure your booking today. To get started, press 1. Otherwise, leave a message after the tone, and a customer service representative will return your call on the next open day, and will help you find the best available options for your needs." },
  // Welcome & main menu
  // Start of the call (Abraham, Nov 16, 2026): separate prompts, in this order. Greeting (always), call recording
  // notice (only when call recording is on), office closed (only when closed), catalog offer (always), main menu.
  greeting: { group: "Welcome & main menu", label: "Greeting (start of every call)", text: "Hi, thank you for calling Hup Up Attractions! Bringing something special to every occasion!" },
  // The greeting's catalog offer was removed (Hark for Abraham, Nov 19, 2026): key 8 is in the main menu and the bookings menu
  catalog_offer: { group: "Welcome & main menu", label: "Catalog offer (no longer played: key 8 is in the main menu)", text: "To receive our catalog by text or email, press 8." },
  // Main menu (Abraham, Nov 16, 2026): one prompt, word for word, one line per sentence (a half-second pause between
  // lines when spoken from the text). The same prompt plays every time the menu plays again, without the greeting.
  main_menu: {
    group: "Welcome & main menu",
    label: "Main menu (plays at the start and every time the menu plays again)",
    lines: true,
    text: [
      "If you know your desired extension, you may press it at any time.",
      "For reservations and bookings, press 1.",
      "For instructions and guidance on using our rental equipment, press 2.",
      "For customer service and general inquiries, press 3.",
      "For questions or assistance with any issues during your rental, press 4.",
      "For delivery and pickup information, press 5.",
      "To learn more about our rental attractions and the services we offer, press 6.",
      "To hear our hours of operation, press 7.",
      "To receive our catalog by text or email, press 8.",
      "For feedback and comments, press 9.",
      "To speak with an operator, press 0.",
      "To hear this menu again, press the star key.",
      "Thank you for choosing Hup Up Attractions!",
    ].join("\n"),
  },
  // Bookings menu after pressing 1 (Abraham, Nov 11, 2026), approved word for word; categories come from Admin.
  // Bookings menu (Hark for Abraham, Nov 19, 2026): three recordings, then the shared star line
  book_r1: { group: "Booking by item (key 1)", label: "Bookings menu, recording 1", text: "To receive our catalog by text or email, press 8." },
  // Abraham, Nov 19, 2026: its own recording, played only the first time the caller reaches the bookings menu
  // Abraham, y, Nov 25, 2026, 2:02 PM: the second line of the bookings menu, first time only
  book_orders_only: { group: "Booking by item (key 1)", label: "Bookings menu, recording 1b: fastest way to order (every time)", text: "The fastest way to place an order is with our easy automated system." },
  book_r2: { group: "Booking by item (key 1)", label: "Bookings menu, recording 2", text: "For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3." },
  book_r3a: { group: "Booking by item (key 1)", label: "Bookings menu, recording 3a (customer service)", text: "For information or questions, press 0 for customer service." },
  // Abraham, Nov 26, 2026: right after 3a in the bookings menu only, from its uploaded recording (no Google voice)
  book_r3c: { group: "Booking by item (key 1)", label: "Bookings menu, recording 3c: customer service hours", text: "Our customer service is open Sunday through Thursday, from 11 AM to 2 PM, and at night from 7:30 PM to 10:30 PM." },
  // Bookings menu key 0 outside customer service hours (Abraham: wording y 3:21 PM, order y 3:27 PM, Nov 25, 2026);
  // (the hours line, book_r3c, plays in the bookings menu only: Abraham, Nov 26, 2026)
  after_hours_closed: { group: "Booking by item (key 1)", label: "Bookings key 0 after hours, line 1: customer service closed", text: "Our customer service is currently closed." },
  after_hours_auto: { group: "Booking by item (key 1)", label: "Bookings key 0 after hours, line 3: use the automated system (key 1)", text: "For the best availability and fastest booking, please use our easy automated system to ensure your booking today. To get started, press 1." },
  after_hours_message: { group: "Booking by item (key 1)", label: "Bookings key 0 after hours, line 4: leave a message", text: "Otherwise, leave a message after the tone, and a customer service representative will return your call on the next open day, and will help you find the best available options for your needs." },
  book_r3b: { group: "Booking by item (key 1)", label: "Bookings menu, recording 3b (schools and organizations)", text: "For schools, corporate events, and organizational bookings, press 9." },
  book_note: { group: "Booking by item (key 1)", label: "Bookings menu: first line (replaced by recording 1, Nov 19)", text: "Please note, orders can be placed only through our automated system. For information or questions, press 0 for customer service." },
  book_corporate: { group: "Booking by item (key 1)", label: "Bookings menu key 9 (replaced by recording 3, Nov 19)", text: "For schools, corporate events, and organizational bookings, press 9." },
  // The one shared star line (Nov 19, 2026): taken out of every menu line; played once after every menu with a way back
  book_back: { group: "Welcome & main menu", label: "Shared: go back (plays after every menu with a way back)", text: "To go back, press star." },
  // Abraham, Nov 23, 2026 (approved): no line says "press pound to continue"; every confirm or read-back line ends with
  // this one recording. 1 confirms and moves on, 2 tries that step again.
  // Abraham, Nov 23, 2026 (approved, word for word; recording ready). Not in the call flow until he says where it plays.
  automated_only: { group: "Welcome & main menu", label: "Automated orders only (where it plays is not decided yet)", text: "Please note, orders can only be placed through our automated system." },
  confirm_ending: { group: "Welcome & main menu", label: "Confirm ending (plays after every confirm or read-back line)", text: "If that is correct, press 1. To try again, press 2." },
  not_valid: { group: "Welcome & main menu", label: "Any menu: a key that is not a choice (Abraham)", text: "Sorry, that is not a valid selection." }, // Nov 19, 2026: then the same recording starts over
  // Main menu key 2 (Abraham W): instructions for each type of attraction. Editable here like every other prompt.
  attraction_choice: { group: "Key 2: Instructions", label: "Which attraction (keys 2 and 3, Abraham)", text: "For jumping balloons, press 1. For laser tag, press 2. For paddle boats, press 3." },
  instr_menu: { group: "Key 2: Instructions", label: "Key 2 menu (Abraham, Phone Menu v3)", text: "For jumping balloon instructions, press 1. For laser tag, press 2. For paddle boats, press 3." },
  attraction_menu_back: { group: "Key 2: Instructions", label: "Which attraction: star for the main menu", text: "To go back to the main menu, press the star key." },
  instr_intro: { group: "Key 2: Instructions", label: "Key 2 opening line", text: "We are happy to help you get the most out of your rental." },
  instr_balloons: {
    group: "Key 2: Instructions",
    pending: true, // Abraham (Phone Menu v3): his scripts are coming
    label: "Instructions: jumping balloons",
    text: "Here is how to enjoy your jumping balloon safely. Setup: our team sets it up on a flat, open area, away from trees, fences, power lines and anything sharp. Keep the blower running and its cord and air tube clear the whole time it is in use. Safe use: everyone takes off their shoes, glasses and anything in their pockets. No food, drinks, gum, silly string or sharp toys inside. Keep big and small children apart, and do not overcrowd it. No flips, wrestling or climbing on the walls. Supervision: a responsible adult must watch the jumping balloon at all times while it is in use. Please follow the age and rider limits printed on the unit. Weather: if the wind picks up, if it rains, or if you hear thunder, have everyone get out right away and unplug the blower. Getting ready for pickup: make sure everyone is out, unplug the blower, remove any toys or trash, and leave the unit where it is. We will take care of folding it. Thank you!",
  },
  instr_laser: {
    group: "Key 2: Instructions",
    pending: true, // Abraham (Phone Menu v3): his scripts are coming
    label: "Instructions: laser tag",
    text: "Here is how to enjoy your laser tag safely. Setup: our team sets up the maze and gets the blasters and vests ready. Keep the blower running and its cord clear, and charge the equipment as our team shows you. Safe use: players walk, never run, inside the maze, and no shoes inside the inflatable. Never point the blasters at anyone's eyes up close, and keep vests fastened. No food or drinks inside. Supervision: a responsible adult must supervise the game at all times. Laser tag is best for children around age six and up, and teens and adults love it too. Weather: if it gets windy, starts to rain, or you hear thunder, stop the game, have everyone get out, and unplug the blower. Bring the blasters and vests inside, out of the rain. Getting ready for pickup: collect every blaster and vest, count them, and put them back in their bins. Make sure the maze is empty and unplugged. We will take care of the rest. Thank you!",
  },
  // Laser tag instructions (Abraham, Nov 25, 2026, 1:28 PM, approved): three parts played in a row (replace instr_laser)
  instr_laser_1: { group: "Key 2: Instructions", label: "Instructions: laser tag, part 1", text: "Here is how to use your laser tag set from Hup Up Attractions. First, charge everything. Place each gun upside down in the charging station, and plug a cable into the side of each vest. A full charge takes one to two hours. Before every game, pair each gun with its vest. Turn on the vest first, then the gun. When the gun says, Ready to Pair, aim it at your vest and shoot." },
  instr_laser_2: { group: "Key 2: Instructions", label: "Instructions: laser tag, part 2", text: "Then, within ten seconds, press the Team button on the back of the front piece of the vest to choose your team color. Press plus or minus on the back of the vest to set your lives. Wait until you hear, Setup complete. Good luck. To play, aim at the other player's vest and pull the trigger. When your gun runs out of shots, press the Reload button. Also press Reload after you change weapons. When your lives run out, you are out of the game." },
  instr_laser_3: { group: "Key 2: Instructions", label: "Instructions: laser tag, part 3", text: "For safety, please keep the set dry, do not push or wrestle, and an adult must watch young children. To turn off a gun or vest, hold the power button for three seconds. A full written guide comes with your rental. If you need help, please call us. Thank you for choosing Hup Up Attractions!" },
  instr_paddle: {
    group: "Key 2: Instructions",
    pending: true, // Abraham (Phone Menu v3): his scripts are coming
    label: "Instructions: paddle boats",
    text: "Here is how to enjoy your paddle boats safely. Setup: our team places the boats in the pool or water area and shows you how they work. Safe use: one rider per boat, unless the boat says otherwise. Riders stay seated, keep their hands and feet inside, and never stand up or bump boats hard. Children who cannot swim should wear a life jacket. Supervision: a responsible adult must watch the water at all times while the boats are in use, and stay close enough to reach a child right away. Please follow the age and weight limits on each boat. Weather: if it gets windy, starts to rain, or you hear thunder, have everyone get out of the water right away. Getting ready for pickup: take the boats out of the water if you can, line them up in one place, and remove any toys or trash. We will take care of the rest. Thank you!",
  },
  attraction_after: { group: "Key 2: Instructions", label: "After instructions or a description: options (keys 2 and 3)", text: "To hear this again, press the star key. To choose another attraction, press 1. To go back to the main menu, press 2." },
  // Main menu key 3 (Abraham W): a description of each type; the items list comes from Admin, so it always matches the website.
  learn_intro: { group: "Key 6: Learn about our rentals", label: "Key 6 opening line", text: "We would love to tell you about our rentals." },
  learn_balloons: {
    group: "Key 6: Learn about our rentals",
    label: "About jumping balloons",
    text: "Our jumping balloons are inflatable bounce houses, and many come with slides or play areas. They are a favorite for birthday parties, family simchas, school events and community celebrations, with options for toddlers and for older kids. Jumping balloons are mostly set up outdoors on grass or a flat, open area. Some smaller units can go indoors in a large room with a high ceiling. Each unit needs open space around it and a nearby power outlet for the blower.",
  },
  learn_laser: {
    group: "Key 6: Learn about our rentals",
    label: "About laser tag",
    text: "Our laser tag comes with blasters and vests, and our inflatable mazes make the game even more exciting. It is a hit with kids around age six and up, teens, and adults, and it is great for parties, schools, camps and group events. Laser tag can be played outdoors, or indoors in a large hall or gym. The maze needs a good amount of open space and a power outlet for the blower.",
  },
  learn_paddle: {
    group: "Key 6: Learn about our rentals",
    label: "About paddle boats",
    text: "Our paddle boats are small, easy-to-steer boats that kids pedal or paddle around the water. They are a fun, special attraction for summer parties, camps and outdoor events. Paddle boats are used outdoors, in a pool or a calm water area with an adult watching. You can rent as many as you need for your space.",
  },
  learn_items: { group: "Key 6: Learn about our rentals", label: "Our items in this category (from Admin)", text: "Our {category} include: {items}.", vars: ["category", "items"] },
  learn_deliver: { group: "Key 6: Learn about our rentals", label: "We deliver (key 6)", text: "We deliver, set up, and pick up, so you can relax and enjoy your event. To book, go back to the main menu and press 1." },
  learn_none: { group: "Key 6: Learn about our rentals", label: "No items in this category right now", text: "We are updating this part of our catalog right now. Please check back with us soon." },
  menu_category: { group: "Welcome & main menu", label: "Menu option for a category", text: "For {category}, press {key}.", vars: ["category", "key"] },
  menu_cart: { group: "Welcome & main menu", label: "Menu option: review cart", text: "Ready to check out? Press 9 to hear your cart." },
  menu_operator: { group: "Welcome & main menu", label: "Menu option: talk to a person", text: "To talk with someone from our team, press 0." },
  menu_speech: { group: "Welcome & main menu", label: "Menu: you can also speak", text: "Or just tell me what you are looking for." },
  menu_repeat: { group: "Welcome & main menu", label: "Menu option: repeat", text: "To hear this again, press star." },
  menu_empty: { group: "Welcome & main menu", label: "No rentals set up yet", text: "We are getting our rentals ready right now. Please call back soon!" },

  // Errors & retries
  idle_warning: { group: "Errors & retries", label: "Inside a booking: 9 minutes with no key (Abraham)", text: "Are you still there? Please press any key to continue. Otherwise, this call will end in one minute." },
  no_input: { group: "Errors & retries", label: "Old no-key line (replaced by the no-choice line, Nov 22, 2026)", text: "Sorry, I did not catch that. No problem, let us try that again." },
  // System-wide no key (Abraham, Nov 22, 2026): after 5 seconds, then the same screen again
  no_choice: { group: "Errors & retries", label: "No key pressed (every key menu, after 5 seconds; then the same screen)", text: "We did not get your choice. Please try again." },
  no_input_final: { group: "Errors & retries", label: "Disconnect line (no key after 3 plays of a menu, or 10 minutes idle in a booking)", text: "It sounds like we got disconnected, but you can call us back at any time. Thank you for calling Hup Up Attractions. Bye for now!" },
  // P-TECH (Abraham, Dec 3, 2026, 9:43 PM ET, exact words; Hark uploads the slower recording, Dec 4, 12:00 AM)
  tech_error: { group: "Errors & retries", label: "Technical problem", text: "Our phone system is having a technical problem right now. Please call us back in a few minutes. We are sorry for the inconvenience, and we are working to make sure this does not happen again." },
  tech_error_paid: { group: "Errors & retries", pending: true, label: "Technical problem after the payment was approved (draft, waiting for Abraham)", text: "Oops, something went wrong on our end, but your payment was approved and your booking is confirmed. Your order number is {number}.", vars: ["number"] }, // PH-30 (c)
  // Hotline A item 40 (Dec 1, 2026): a booking step that failed and stays in booking (cart, categories, box 25):
  // went_wrong says "back to the main menu", which was untrue there. Waits for Abraham's words (silent until approved).
  went_wrong_try: { group: "Errors & retries", pending: true, label: "Something went wrong, staying in booking (not the main menu)", text: "Sorry, something went wrong. Please try again." },
  went_wrong: { group: "Errors & retries", label: "Something went wrong, back to menu", text: "Sorry, something went wrong. Let us head back to the main menu." },
  went_wrong_plain: { group: "Errors & retries", pending: true, label: "Something went wrong, with no word of where the call goes (draft, waiting for Abraham; PH-21)", text: "Sorry, something went wrong." },

  // Browsing
  category_intro: { group: "Browsing", label: "Category intro", text: "Awesome, {category}!", vars: ["category"] },
  category_item: { group: "Browsing", label: "Item option in a category", text: "For the {item}, press {key}.", vars: ["item", "key"] },
  back_to_menu: { group: "Browsing", label: "Go back option (replaced by the one shared star line, Nov 19)", text: "To go back, press star." },
  category_empty: { group: "Browsing", label: "Category has no items", text: "Sorry, nothing is available in that section right now. Please check again later." }, // Abraham, Nov 22, 2026: then the bookings menu
  product_intro: { group: "Browsing", label: "Item intro", text: "Great choice! The {item} is {price}. Delivery is available for an additional fee, and our team will give you the delivery price.", vars: ["item", "price"] },
  product_options: { group: "Browsing", label: "Item options", text: "To hear more about it, press 1. To add it to your cart, press 2." },
  product_default_desc: { group: "Browsing", label: "Description when an item has none", text: "The {item} is one of our most popular rentals. Kids love it!", vars: ["item"] },

  // Booking by item (Abraham, Nov 9, 2026): category, item, date; if booked, the nearest options
  book_intro: { group: "Booking by item (key 1)", label: "Before the categories", text: "Let us find the right rental for your event." },
  book_category_list: { group: "Booking by item (key 1)", label: "Before the items in a category", text: "Here are our {category}.", vars: ["category"] },
  book_date_prompt: { group: "Booking by item (key 1)", label: "Ask for the event date (keypad)", text: "Using your keypad, please enter your event date: two digits for the month, then two digits for the day. For example, for March fifth, press 0, 3, 0, 5." },
  // Chanukah and Chol Hamoed (Abraham, Nov 18, 2026). Box 150 and box 149 approved word for word.
  fri_mutze_check: { group: "Booking by item (key 1)", label: "Box 150: Friday date check (Chanukah and Chol Hamoed only)", text: "You entered {date}. If that is correct, press 1. To keep your rental for Mutze Shabbes, press 2. To enter a different date, press 3.", vars: ["date"] }, // approved Nov 25, 2026, 12:16 PM (exact text, recording uploaded) (no pound to continue)
  fri_mutze_price: { group: "Booking by item (key 1)", label: "Box 149: Friday plus Mutze Shabbes", text: "For Friday and Mutze Shabbes, you will be charged for only one and a half days, a total of {price}. Your rental will be picked up on {date}, at 9:00 AM. Please make sure it is ready outside on time.", vars: ["price", "date"] },
  // Abraham, Nov 30, 2026, 12:52 PM ET (final): when the Owner sets Friday + Mutze Shabbes to anything but one and a half
  // days, box 149 says this instead (no "one and a half days"); pieces 2 and 3 are box 149's own recordings
  fri_mutze_price_plain: { group: "Booking by item (key 1)", label: "Box 149 (plain): Friday plus Mutze Shabbes when it is not charged as one and a half days", text: "For Friday and Mutze Shabbes, your total is {price}. Your rental will be picked up on {date}, at 9:00 AM. Please make sure it is ready outside on time.", vars: ["price", "date"] },
  fri_only: { group: "Booking by item (key 1)", label: "Friday only (after pound in box 150), NOT APPROVED yet (Abraham's draft, Nov 19)", text: "For Friday, you will be charged for one full day, a total of {price}. Your rental will be picked up one hour after Shabbes. Please make sure it is ready outside on time.", vars: ["price"], pending: true },
  // Jumping balloons (Abraham, Nov 19, 2026, approved): box 153 menu, box 154 when a balloon is chosen
  // Old-cart item added (Nov 19, 2026)
  // Box 25 for laser tag and paddle boats (Abraham, Nov 22, 2026): a second one while another is free that date
  box25_added: { group: "Booking by item (key 1)", label: "Box 25: Successfully added to your cart (every item)", text: "Successfully added to your cart: {qty} {item}.", vars: ["qty", "item"] }, // Nov 25, 2026, 2:02 PM: no date, no item number
  second_laser: { group: "Booking by item (key 1)", label: "Box 25, laser tag: To add another, press 1 (while another set is free)", text: "To add another, press 1." },
  second_paddle: { group: "Booking by item (key 1)", label: "Box 25, paddle boats: To add a second one, press 1", text: "To add a second one, press 1." },
  // Deep check Dec 2 item 15 (rule: the price in every add offer): drafts, played only with Admin "addOfferSaysPrice"
  // on and once Abraham approves the exact words; until then the lines above
  second_laser_price: { group: "Booking by item (key 1)", label: "Box 25, laser tag, with the price (draft for Abraham; plays with Add Offers Say the Price on)", text: "To add another for {price}, press 1.", vars: ["price"], pending: true },
  second_paddle_price: { group: "Booking by item (key 1)", label: "Box 25, paddle boats, with the price (draft for Abraham; plays with Add Offers Say the Price on)", text: "To add a second one for {price}, press 1.", vars: ["price"], pending: true },
  stay_on_line: { group: "Booking by item (key 1)", label: "Shared: Otherwise, stay on the line (add-on offers)", text: "Otherwise, stay on the line." },
  box25_keep: { group: "Booking by item (key 1)", label: "Box 25: keep shopping (every item)", text: "To keep shopping, for same day, press 1. For another day, press 2." },
  // Jumping balloons list (Nov 19, 2026, replaces box 153): the opening, then one line per balloon, then the cart line
  // Jumping balloon list (Abraham, Nov 22, 2026): each balloon = 3 fixed recordings: name, full item number, "press N."
  balloon_name_7201: { group: "Booking by item (key 1)", label: "Jumping balloons list: Soft Hop, name", text: "For the Soft-Hop," },
  balloon_num_7201: { group: "Booking by item (key 1)", label: "Jumping balloons list: Soft Hop, item number", text: "item seven two zero one" },
  balloon_name_7202: { group: "Booking by item (key 1)", label: "Jumping balloons list: Sunlight Spot, name", text: "For the Sunlight-Spot," },
  balloon_num_7202: { group: "Booking by item (key 1)", label: "Jumping balloons list: Sunlight Spot, item number", text: "item seven two zero two" },
  balloon_name_7203: { group: "Booking by item (key 1)", label: "Jumping balloons list: Blue Bounce, name", text: "For the Blue-Bounce," },
  balloon_num_7203: { group: "Booking by item (key 1)", label: "Jumping balloons list: Blue Bounce, item number", text: "item seven two zero three" },
  balloon_name_7204: { group: "Booking by item (key 1)", label: "Jumping balloons list: Ball Buster, name", text: "For the Ball-Buster," },
  balloon_num_7204: { group: "Booking by item (key 1)", label: "Jumping balloons list: Ball Buster, item number", text: "item seven two zero four" },
  balloon_name_7205: { group: "Booking by item (key 1)", label: "Jumping balloons list: Rising Joy, name", text: "For the Rising-Joy," },
  balloon_num_7205: { group: "Booking by item (key 1)", label: "Jumping balloons list: Rising Joy, item number", text: "item seven two zero five" },
  balloon_name_7206: { group: "Booking by item (key 1)", label: "Jumping balloons list: Family Fun, name", text: "For the Family-Fun," },
  balloon_num_7206: { group: "Booking by item (key 1)", label: "Jumping balloons list: Family Fun, item number", text: "item seven two zero six" },
  balloon_name_7207: { group: "Booking by item (key 1)", label: "Jumping balloons list: Adventure Zone, name", text: "For the Adventure-Zone," },
  balloon_num_7207: { group: "Booking by item (key 1)", label: "Jumping balloons list: Adventure Zone, item number", text: "item seven two zero seven" },
  balloon_name_7208: { group: "Booking by item (key 1)", label: "Jumping balloons list: Wide Slide, name", text: "For the Wide-Slide," },
  balloon_num_7208: { group: "Booking by item (key 1)", label: "Jumping balloons list: Wide Slide, item number", text: "item seven two zero eight" },
  balloon_name_7209: { group: "Booking by item (key 1)", label: "Jumping balloons list: Amusing Obstacle, name", text: "For the Amusing-Obstacle," },
  balloon_num_7209: { group: "Booking by item (key 1)", label: "Jumping balloons list: Amusing Obstacle, item number", text: "item seven two zero nine" },
  balloon_name_7210: { group: "Booking by item (key 1)", label: "Jumping balloons list: Mega Mountain, name", text: "For the Mega-Mountain," },
  balloon_num_7210: { group: "Booking by item (key 1)", label: "Jumping balloons list: Mega Mountain, item number", text: "item seven two one zero" },
  balloon_name_7211: { group: "Booking by item (key 1)", label: "Jumping balloons list: Wheel Thrill, name", text: "For the Wheel-Thrill," },
  balloon_num_7211: { group: "Booking by item (key 1)", label: "Jumping balloons list: Wheel Thrill, item number", text: "item seven two one one" },
  balloon_name_7212: { group: "Booking by item (key 1)", label: "Jumping balloons list: Bounce Blast, name", text: "For the Bounce-Blast," },
  balloon_num_7212: { group: "Booking by item (key 1)", label: "Jumping balloons list: Bounce Blast, item number", text: "item seven two one two" },
  // Hotline A item 47 (Dec 1, 2026): a balloon added in Admin (not one of the 12 recorded), keys 13 and on. Waits for
  // Abraham's words (no item number in Admin): read on preview only until approved
  // New plan 9C item 22 (Dec 2, 2026): categories without a key 1 to 7, behind key 9 (Phone settings, off by default)
  cats_more: { group: "Booking by item (key 1)", pending: true, label: "Categories menu: more categories (key 9)", text: "For more categories, press 9." },
  cats_more_8: { group: "Booking by item (key 1)", pending: true, label: "Categories menu: more categories on key 8 (PH-12, draft, waiting for Abraham)", text: "For more categories, press 8." },
  cats_more_item: { group: "Booking by item (key 1)", pending: true, label: "More categories: one category", text: "For {category}, press {key}.", vars: ["category", "key"] },
  // New plan 9C item 22 (Dec 2, 2026): asked only in a category set to ask the quantity (Phone settings, off by default)
  qty_ask: { group: "Booking by item (key 1)", pending: true, label: "How many (a category that asks the quantity)", text: "How many would you like? Please enter a number from 1 to {max}.", vars: ["max"] },
  // Hotline item 47 (Abraham, Dec 2, 2026): "a balloon with no recording uses TTS in the current voice": the approved box
  // 153 pieces ("For the Soft-Hop," and "press 1.") with the balloon's name and key; live (no longer waiting)
  // PH-11 (Dec 2, 2026): an added balloon's own short screen (Admin "extraBalloonsMode" = describe); draft
  balloon_extra_info: { group: "Booking by item (key 1)", pending: true, label: "Jumping balloons: an added balloon's short screen (draft, waiting for Abraham)", text: "You chose the {item}. To book it, press 1. To go back to the balloons, press star.", vars: ["item"] },
  balloon_extra: { group: "Booking by item (key 1)", label: "Jumping balloons list: a balloon with no recording (added in Admin)", text: "For the {item}, press {key}.", vars: ["item", "key"] },
  balloon_key_1: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 1", text: "press 1." },
  balloon_key_2: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 2", text: "press 2." },
  balloon_key_3: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 3", text: "press 3." },
  balloon_key_4: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 4", text: "press 4." },
  balloon_key_5: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 5", text: "press 5." },
  balloon_key_6: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 6", text: "press 6." },
  balloon_key_7: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 7", text: "press 7." },
  balloon_key_8: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 8", text: "press 8." },
  balloon_key_9: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 9", text: "press 9." },
  balloon_key_10: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 10", text: "press 10." },
  balloon_key_11: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 11", text: "press 11." },
  balloon_key_12: { group: "Booking by item (key 1)", label: "Jumping balloons list: press 12", text: "press 12." },
  // Laser tag item list (box 13b, Abraham, Nov 22, 2026): no opening line; then the shared cart and star lines
  laser_item_1: { group: "Booking by item (key 1)", label: "Laser tag list, key 1", text: "For the inflatable maze with a six-pack of laser guns, press 1." },
  laser_item_2: { group: "Booking by item (key 1)", label: "Laser tag list, key 2", text: "For the inflatable maze with a four-pack of laser guns, press 2." },
  laser_item_3: { group: "Booking by item (key 1)", label: "Laser tag list, key 3", text: "For a six-pack of laser guns without the maze, press 3." },
  laser_item_4: { group: "Booking by item (key 1)", label: "Laser tag list, key 4", text: "For a four-pack of laser guns without the maze, press 4." },
  balloons_open: { group: "Booking by item (key 1)", label: "Jumping balloons list: opening", text: "Here are our jumping balloons. Please note, our jumping balloons are not for water use." },
  // Laser tag and paddle boats lists (Nov 19, 2026): openings not final; slots only, not on the live line yet
  laser_open: { group: "Booking by item (key 1)", label: "Laser tag list: opening", text: "Here are our laser tag sets." },
  paddle_open: { group: "Booking by item (key 1)", label: "Paddle boat list: opening", text: "Here are our paddle boat packages." },
  box153: { group: "Booking by item (key 1)", label: "Box 153: jumping balloons menu (replaced by the new list, Nov 19)", text: "For Soft Hop, item seven two zero one, press 1. For Sunlight Spot, item seven two zero two, press 2. For Blue Bounce, item seven two zero three, press 3. For Ball Buster, item seven two zero four, press 4. For Rising Joy, item seven two zero five, press 5. For Family Fun, item seven two zero six, press 6. For Adventure Zone, item seven two zero seven, press 7. For Wide Slide, item seven two zero eight, press 8. For Amusing Obstacle, item seven two zero nine, press 9. For Mega Mountain, item seven two one zero, press 1 0. For Bounce Blast, item seven two one one, press 1 1. For Wheel Thrill, item seven two one two, press 1 2. To go back, press star." },
  box154: { group: "Booking by item (key 1)", label: "Box 154: jumping balloon chosen", text: "{item}, item {number}, {price}. To add it to your shopping cart, press 1. For description and dimensions, press 2.", vars: ["item", "number", "price"] },
  box155: { group: "Booking by item (key 1)", label: "Box 155: balloon description (from the Catalog) and dimensions", text: "{description} The {item} measures {length} feet long, {width} feet wide, and {height} feet tall. To add it to your shopping cart, press 1.", vars: ["description", "item", "length", "width", "height"] }, // approved Nov 18, 2026
  // Box 156 (Abraham, Nov 19, 2026, approved): before payment, only when the customer has a discount from the Owner
  box156: { group: "Checkout", label: "Box 156: discount applied (only when the customer has a discount)", text: "The total of your order is {amount}. We are happy to let you know that a discount of {discount} has been applied to your order. Your new total is {newtotal}.", vars: ["amount", "discount", "newtotal"] },
  book_date_entered: { group: "Booking by item (key 1)", label: "Confirm the date", text: "You entered {date}.", vars: ["date"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  // Abraham, Nov 15, 2026: unfinished cart from the last call (drafts for his OK)
  // Welcome back (Abraham, Nov 17, 2026), his wording: approved. {items} = "one Castle and one Laser tag set for Tuesday, December 22"
  resume_offer: { group: "Booking by item (key 1)", label: "Welcome back: last call's unfinished cart", text: "Welcome back! On your last call you had in your cart {items} for {date}. To check if they are still available, press 1. To start a new order, press 2.", vars: ["items", "date"] },
  // Item taken, whole phone system (Abraham, Nov 17, 2026), his wording
  // Item booked, whole system (Nov 19, 2026): replaces the bigger and smaller size screen
  // Item taken (Abraham, Nov 19, 2026, 10:25 PM): ONE prompt for the whole phone system, also when someone just booked the
  // last one while the caller was choosing. Then the shared cart line and the shared star line.
  // Abraham's approved line (Nov 27, 2026, 12:01 AM): one recording, no changing parts
  // Item taken menu v2 (Abraham, Dec 3, 2026, 10:50 PM ET, final; Admin "itemTakenMenuV2", Off = today): the lines, with
  // their changing parts spoken live (Puck); each fixed part is its own recording slot (it_l07a ... it_l17)
  it_line07: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 7 (Screen 2, always)", text: "To hear all {category} available on this date, press 3.", vars: ["category"] },
  it_line08: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 8 (Screen 2, nothing free in the category that day)", text: "We are sorry, there are no more {category} available on {date}. For the nearest available date, press 2.", vars: ["category", "date"] },
  it_line09: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 9 (Screen 3, the day before free)", text: "Good news! The {item} is available the day before, on {date}. To choose this date, press 1.", vars: ["item", "date"] },
  it_line10: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 10 (Screen 3, the next day free)", text: "It is also available the next day, on {date}. To choose this date, press 2.", vars: ["date"] },
  it_line11: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 11 (Screen 3, the first free date before)", text: "The first free date before your event date is {date}. To choose it, press 1.", vars: ["date"] },
  it_line12: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 12 (Screen 3, the next free date after)", text: "The next free date after your event date is {date}. To choose it, press 2.", vars: ["date"] },
  it_line15: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 15 (Screen 4, every cart item free)", text: "All the items in your cart will be moved to {date}. To confirm this change, press 1. To hear all {category} available on this date, press 2.", vars: ["date", "category"] },
  it_line16_a: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 16, first part (Screen 4, a cart item taken on the caller's own date)", text: "All the items in your cart will be moved to {date}. Please note, the {item} is not available on this date and will be removed from your cart.", vars: ["date", "item"] },
  it_line16_note: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 16, the note again for each further item taken that date", text: "Please note, the {item} is not available on this date and will be removed from your cart.", vars: ["item"] },
  it_line16_b: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 16, last part", text: "To confirm this change, press 1. To hear all {category} available on this date, press 2.", vars: ["category"] },
  it_line17: { group: "Booking by item (key 1)", label: "Item taken menu v2, line 17 (after key 1 on Screen 4)", text: "Your order date has been changed to {date}.", vars: ["date"] },
  it_l07a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l07a", text: "To hear all" },
  it_l07b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l07b", text: "available on this date, press 3." },
  it_l08a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l08a", text: "We are sorry, there are no more" },
  it_l08b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l08b", text: "available on" },
  it_l08c: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l08c", text: "For the nearest available date, press 2." },
  it_l09a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l09a", text: "Good news! The" },
  it_l09b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l09b", text: "is available the day before, on" },
  it_l09c: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l09c", text: "To choose this date, press 1." },
  it_l10a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l10a", text: "It is also available the next day, on" },
  it_l10b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l10b", text: "To choose this date, press 2." },
  it_l11a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l11a", text: "The first free date before your event date is" },
  it_l11b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l11b", text: "To choose it, press 1." },
  it_l12a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l12a", text: "The next free date after your event date is" },
  it_l12b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l12b", text: "To choose it, press 2." },
  it_l13: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l13", text: "To choose another date, press 3." },
  it_l14: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l14", text: "To choose another item, press 4." },
  it_l15a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l15a", text: "All the items in your cart will be moved to" },
  it_l15b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l15b", text: "To confirm this change, press 1. To hear all" },
  it_l15c: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l15c", text: "available on this date, press 2." },
  it_l16a: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l16a", text: "Please note, the" },
  it_l16b: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l16b", text: "is not available on this date and will be removed from your cart." },
  it_l17: { group: "Booking by item (key 1)", label: "Item taken menu v2, slot it_l17", text: "Your order date has been changed to" },
  item_not_available: { group: "Booking by item (key 1)", label: "Item taken (whole phone system, one recording)", text: "Sorry, that item is not available on that day. To hear the closest sizes, press 1. To hear the nearest days for this item, press 2." },
  item_not_available_dates_first: { group: "Booking by item (key 1)", pending: true, label: "Item taken, nearest days first, for the categories chosen in Phone settings (draft, waiting for Abraham)", text: "Sorry, that item is not available on that day. To hear the nearest days for this item, press 1. To hear the closest sizes, press 2." },
  item_not_available_days_only: { group: "Booking by item (key 1)", pending: true, label: "Item taken, nearest days only, for items with no other size (draft, waiting for Abraham)", text: "Sorry, that item is not available on that day. To hear the nearest days for this item, press 1." },
  item_taken: { group: "Booking by item (key 1)", label: "Item taken menu v2, Screen 1 (the approved line; with the v2 switch off the phone plays item_not_available)", text: "We are sorry, the {item} is no longer available for {date}. To check the closest available {category} on the same date, press 1. For the nearest available date, press 2.", vars: ["item", "date", "category"] },
  // Key 2 on item taken: NOT APPROVED yet (draft for Abraham), on preview only; the live line goes to the date prompt
  // Item taken, nearest options (Abraham, Nov 25, 2026, 8:08 PM). Waiting for his OK on the wording: until then the
  // live voice says this exact text (the feature works now); recordings go in these slots
  taken_size_down: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 1: the next size down (replaced Nov 30, 2026)", text: "For the next size down, the {item}, press 1.", vars: ["item"] },
  taken_size_up: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 1: the next size up (replaced Nov 30, 2026)", text: "For the next size up, the {item}, press 2.", vars: ["item"] },
  // Abraham, Nov 30, 2026, 1:19 PM ET (final, approved; Hark recorded the pieces): item taken, key 1, for every item in
  // every category (no word "size"). Both free: smaller = 1, larger = 2. Only the larger: it is key 1. Only the smaller: 1,
  // then "A larger option is not available for your date." The "To choose it, press 1 / 2." endings are their own slots.
  taken_smaller: { group: "Booking by item (key 1)", label: "Item taken, key 1: the smaller option free that date (press 1)", text: "The smaller option we have available for your date is the {item}. To choose it, press 1.", vars: ["item"] },
  taken_larger_after: { group: "Booking by item (key 1)", label: "Item taken, key 1: the larger option, after the smaller one (press 2)", text: "The larger option is the {item}. To choose it, press 2.", vars: ["item"] },
  taken_larger_only: { group: "Booking by item (key 1)", label: "Item taken, key 1: only the larger option is free (press 1)", text: "A smaller option is not available for your date. The larger option is the {item}. To choose it, press 1.", vars: ["item"] },
  taken_no_larger: { group: "Booking by item (key 1)", label: "Item taken, key 1: no larger option free (after the smaller option)", text: "A larger option is not available for your date." },
  taken_choose_press1: { group: "Booking by item (key 1)", label: "Item taken, key 1: shared ending \"To choose it, press 1.\"", text: ". To choose it, press 1." },
  taken_choose_press2: { group: "Booking by item (key 1)", label: "Item taken, key 1: shared ending \"To choose it, press 2.\"", text: ". To choose it, press 2." },
  taken_day_before: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: the day before", text: "The {item} is available on {date}, the day before. To choose that day, press 1.", vars: ["item", "date"] },
  taken_day_after: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: also the day after", text: "It is also available on {date}, the day after. To choose that day, press 2.", vars: ["date"] },
  taken_day_after_only: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: only the day after", text: "The {item} is available on {date}, the day after. To choose that day, press 2.", vars: ["item", "date"] },
  taken_nearest_before: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: the nearest date before", text: "The nearest date before your date is {date}. To choose it, press 1.", vars: ["date"] },
  taken_nearest_after: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: the nearest date after", text: "The nearest date after your date is {date}. To choose it, press 2.", vars: ["date"] },
  // Hotline A item 45 (Dec 1, 2026): nothing free on any day near or within three months; waits for Abraham's words
  taken_no_dates: { group: "Booking by item (key 1)", pending: true, label: "Item taken, key 2: no free date at all (before the date question)", text: "The {item} is not available on any date in the next three months.", vars: ["item"] },
  nearest_date: { group: "Booking by item (key 1)", label: "Item taken, key 2: the nearest available date (NOT APPROVED yet)", text: "The {item} is available on {date}. To book it for that date, press 1. Otherwise, please pick another date.", vars: ["item", "date"], pending: true },

  // Date & quantity
  date_prompt: { group: "Date & quantity", label: "Ask for the party date", text: "What day is your party? Just say the date, like November 8th. Or type the month and day on your keypad. For November 8th, that is 1, 1, 0, 8." },
  date_past: { group: "Date & quantity", label: "Date already passed", text: "The date you picked has already passed. Please pick another date." },
  date_too_far: { group: "Date & quantity", label: "Date too far ahead", text: "We can book with you right now for the next three months. Please pick another date." },
  date_unclear: { group: "Date & quantity", label: "Did not understand the date", text: "Sorry, I did not get that date. Please try that again." },
  date_confirm_day: { group: "Date & quantity", label: "Confirm the date (whole rental day, delivery and pickup times)", text: "Got it, {date}! We will deliver that day between 9 AM and noon, and pick up on {pickup}. Please have the rental outside your door by 9 AM that morning. If that is right, press pound to continue. To pick a different date, press 1.", vars: ["date", "pickup"] },
  sold_out: { group: "Date & quantity", label: "Item booked up", text: "Oh no, the {item} is all booked up on {date}.", vars: ["item", "date"] },
  sold_out_options_cart: { group: "Date & quantity", label: "Booked-up options (has cart)", text: "To look at other rentals, press 1. To hear your cart, press 9." }, // star line approved Nov 18, 2026
  sold_out_options: { group: "Date & quantity", label: "Booked-up options (no cart)", text: "To try a different date, press 1. To look at other rentals, press 2." }, // star line approved Nov 18, 2026
  only_some_left: { group: "Date & quantity", label: "Fewer left than asked", text: "Oh, only {count} are left for that date.", vars: ["count"] },
  // PH-04 (Dec 2, 2026): welcome back, other old items taken meanwhile, named in one line (draft, waiting for Abraham)
  resume_taken_all: { group: "Date & quantity", pending: true, label: "Welcome back: the old items no longer free, in one line (draft, waiting for Abraham)", text: "Sorry, {items} are not available on your date.", vars: ["items"] },
  just_booked: { group: "Date & quantity", label: "Someone just booked it", text: "Oh no, someone just grabbed the last {item} for that date.", vars: ["item"] },

  // Cart
  // Item added, whole phone system (Abraham, Nov 17, 2026), his wording
  item_added: { group: "Cart", label: "Item added to cart (every time)", text: "This item is successfully added to your cart." },
  keep_shopping: { group: "Cart", label: "After an item is added: keep shopping or the cart", text: "To keep shopping, press 1." },
  another_day: { group: "Cart", label: "After an item is added: book another day (Abraham)", text: "To book another day, press 2." },
  // Ocean balls after every jumping balloon (Abraham, Nov 17, 2026), his wording ("#" is said as pound)
  // Ocean balls v2 (Abraham, Nov 25, 2026, 14:08-14:12): once per call after the first jumping balloon, 9 opens the
  // amounts menu; the cart offers it while a balloon is in the cart. Each line its own slot.
  ocean_offer: { group: "Cart", label: "Ocean balls: offer after the first jumping balloon of the call", text: "To add ocean balls, press 9." },
  ocean_offer_price: { group: "Cart", label: "Ocean balls offer with the starting price (draft for Abraham; plays with Add Offers Say the Price on)", text: "To add ocean balls, starting at {price}, press 9.", vars: ["price"], pending: true }, // deep check Dec 2 item 15
  // P13 (Abraham, Dec 3, 2026, 9:23 PM ET, his exact words): the ocean balls set was booked a moment before confirming
  ocean_taken: { group: "Cart", label: "Ocean balls taken a moment ago (press 1 for the closest packs)", text: "Sorry, that item is not available on that day. To hear the closest packs, press 1." },
  ocean_200: { group: "Cart", label: "Ocean balls menu: 200 balls", text: "To add 200 balls for only {price}, press 1.", vars: ["price"] } /* decision 29 (Abraham, Nov 29, 2026): the real price, from Admin, for every day of the booking */,
  ocean_200_full: { group: "Cart", label: "Ocean balls menu: 200 balls (charged its full price: no \"only\")", text: "To add 200 balls for {price}, press 1.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  ocean_500: { group: "Cart", label: "Ocean balls menu: 500 balls", text: "To add 500 balls for only {price}, press 2.", vars: ["price"] } /* decision 29 (Abraham, Nov 29, 2026): the real price, from Admin, for every day of the booking */,
  ocean_500_full: { group: "Cart", label: "Ocean balls menu: 500 balls (charged its full price: no \"only\")", text: "To add 500 balls for {price}, press 2.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  ocean_700: { group: "Cart", label: "Ocean balls menu: 700 balls", text: "To add 700 balls for only {price}, press 3.", vars: ["price"] } /* decision 29 (Abraham, Nov 29, 2026): the real price, from Admin, for every day of the booking */,
  ocean_700_full: { group: "Cart", label: "Ocean balls menu: 700 balls (charged its full price: no \"only\")", text: "To add 700 balls for {price}, press 3.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  cart_ocean: { group: "Cart", label: "Cart: add ocean balls (while a jumping balloon is in the cart)", text: "To add ocean balls, press 9." },
  cart_ocean_price: { group: "Cart", label: "Cart: add ocean balls with the starting price (draft for Abraham; plays with Add Offers Say the Price on)", text: "To add ocean balls, starting at {price}, press 9.", vars: ["price"], pending: true }, // deep check Dec 2 item 15
  ocean_balls: { group: "Cart", label: "Ocean balls (after every jumping balloon)", text: "Would you like to add ocean balls? To add 200 balls for $10, press 1. To add 500 balls for $15, press 2. To add 700 balls for $20, press 3." }, // then the shared skip line (Nov 19, 2026)
  // The one shared skip recording (Abraham, Nov 19, 2026): after every add-on offer with a skip
  skip_pound: { group: "Cart", label: "Shared: skip (after ocean balls, laser guns, delivery directions, promo texts)", text: "To skip, press pound." },
  // Laser tag extra packs (Abraham, Nov 17, 2026): offered after a maze or guns, like ocean balls. Approved word for word.
  // Abraham, Nov 24, 2026: add ocean balls from the cart. DRAFT wording (Abraham approves the exact text, Hark records it)
  cart_add_balls: { group: "Cart", label: "Cart: add ocean balls (draft, waiting for Abraham's wording)", text: "To add ocean balls, press 5.", pending: true },
  // Laser tag extra gun sets (Abraham, Nov 25, 2026, 14:06 and 14:41): after the 1st extra set, then after the 2nd
  laser_second_set: { group: "Cart", label: "Box 25b: after the first extra gun set (key 1 = one more of the same)", text: "To add a second one, press 1." },
  laser_third_set: { group: "Cart", label: "Box 25b: after the second extra gun set, the third at half price (the price is said between the two pieces)", text: "To add a third gun set for half price, only {price}, press 1.", vars: ["price"] },
  // Key 9 "add another laser set" (Abraham, Nov 26, 2026, approved word for word): right after any laser set is added
  lset_nomaze_second_6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 1. Without maze: second six-pack", text: "To add a second six-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_second_6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 1. Without maze: second six-pack (charged its full price: no \"only\")", text: "To add a second six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_second_4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 2. Without maze: second four-pack", text: "To add a second four-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_second_4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 2. Without maze: second four-pack (charged its full price: no \"only\")", text: "To add a second four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_third_6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 3. Without maze: third six-pack, half price", text: "To add a third six-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_third_6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 3. Without maze: third six-pack, half price (charged its full price: no \"only\")", text: "To add a third six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_third_4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 4. Without maze: third four-pack, half price", text: "To add a third four-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_third_4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 4. Without maze: third four-pack, half price (charged its full price: no \"only\")", text: "To add a third four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_second_no6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 5. Without maze, second set: six-packs sold out, a four-pack instead", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_second_no6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 5. Without maze, second set: six-packs sold out, a four-pack instead (charged its full price: no \"only\")", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_second_no4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 6. Without maze, second set: four-packs sold out, a six-pack instead", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_second_no4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 6. Without maze, second set: four-packs sold out, a six-pack instead (charged its full price: no \"only\")", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_third_no6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 7. Without maze, third set: six-packs sold out, a four-pack at half price", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_third_no6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 7. Without maze, third set: six-packs sold out, a four-pack at half price (charged its full price: no \"only\")", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_nomaze_third_no4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 8. Without maze, third set: four-packs sold out, a six-pack at half price", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_nomaze_third_no4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 8. Without maze, third set: four-packs sold out, a six-pack at half price (charged its full price: no \"only\")", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_second_6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 9. With maze: second six-pack", text: "To add a second six-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_second_6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 9. With maze: second six-pack (charged its full price: no \"only\")", text: "To add a second six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_second_4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 10. With maze: second four-pack", text: "To add a second four-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_second_4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 10. With maze: second four-pack (charged its full price: no \"only\")", text: "To add a second four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_third_6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 11. With maze: third six-pack, half price", text: "To add a third six-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_third_6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 11. With maze: third six-pack, half price (charged its full price: no \"only\")", text: "To add a third six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_third_4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 12. With maze: third four-pack, half price", text: "To add a third four-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_third_4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 12. With maze: third four-pack, half price (charged its full price: no \"only\")", text: "To add a third four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_second_no6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 13. With maze, second set: six-packs sold out, a four-pack instead", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_second_no6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 13. With maze, second set: six-packs sold out, a four-pack instead (charged its full price: no \"only\")", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_second_no4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 14. With maze, second set: four-packs sold out, a six-pack instead", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_second_no4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 14. With maze, second set: four-packs sold out, a six-pack instead (charged its full price: no \"only\")", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_third_no6: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 15. With maze, third set: six-packs sold out, a four-pack at half price", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_third_no6_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 15. With maze, third set: six-packs sold out, a four-pack at half price (charged its full price: no \"only\")", text: "We have no more six-packs to add for that day. To add a four-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  lset_maze_third_no4: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 16. With maze, third set: four-packs sold out, a six-pack at half price", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for half price, only {price}, press 9.", vars: ["price"] }, // decision 29 / U39: the real price (Nov 29, 2026)
  lset_maze_third_no4_full: { group: "Laser tag extra sets (key 9)", label: "Box 25 laser offer 16. With maze, third set: four-packs sold out, a six-pack at half price (charged its full price: no \"only\")", text: "We have no more four-packs to add for that day. To add a six-pack of laser guns for {price}, press 9.", vars: ["price"] }, // Abraham, Nov 30, 2026, 10:24 PM ET: "For the days what is charged full price you can take off the word 'only'."
  laser_packs: { group: "Cart", label: "Laser guns add-on (only right after an inflatable maze is added)", text: "Would you like to add more laser guns? To add a six-pack laser tag for $75, press 1. To add a four-pack laser tag for $50, press 2." }, // Nov 19, 2026: only after an inflatable maze; then the shared skip line
  added: { group: "Cart", label: "Item added to cart", text: "Woohoo! I added {items} to your cart for {date}. It is saved just for you while we are on the phone.", vars: ["items", "date"] },
  after_add: { group: "Cart", label: "After adding", text: "To keep shopping, press 1. To check out, press 9." },
  // P30 (Abraham, Dec 3, 2026, 11:31 PM ET, approved exact; Hark recorded them in Puck)
  cart_warn_5: { group: "Cart", label: "Cart hold: 5 minutes left with no key (P30)", text: "Your cart will be released in five minutes. To keep your items, please press any key." },
  cart_warn_1: { group: "Cart", label: "Cart hold: 1 minute left with no key (P30)", text: "Your cart will be released in one minute. To keep your items, please press any key now." },
  // P32 (Abraham, Dec 3, 2026, 11:27 PM ET): draft; until approved, the approved cart_empty line plays instead
  cart_empty_cats: { group: "Cart", pending: true, label: "Categories key 0 with an empty cart (draft, waiting for Abraham)", text: "Your shopping cart is empty. Let us start shopping!" },
  cart_empty: { group: "Cart", label: "Cart is empty (0 in an item list; then the same list again)", text: "Your shopping cart is empty right now. Let us start shopping!" }, // Abraham, Nov 30, 2026, 10:19 PM ET: NO short forms in any phone line (the approved words; the recording says them)
  bounce_water_note: { group: "Cart", label: "Before a bounce house is added (Abraham, Phone Menu v3)", text: "Please note, our bounce houses are not for water use." },
  checkout_tax_note: { group: "Cart", label: "Before checkout (Abraham, Phone Menu v3)", text: "Taxes will be calculated after checkout." },
  cart_summary: { group: "Cart", label: "Cart summary", text: "Here is your cart: {items}, for {date}. Your rental total is {total}, plus delivery and sales tax.", vars: ["items", "date", "total"] },
  // Key 1 booking, several days on one call (Abraham, Nov 8, 2026). day_choice and cart_key are Abraham's exact lines.
  day_choice: { group: "Cart", label: "After an item: same day or another day (Abraham)", text: "For the same day, press 1. For another day, press 2." },
  cart_key: { group: "Cart", label: "Shared cart line: every booking step before the cart or checkout", text: "To go to your shopping cart, press 0." },
  cart_intro: { group: "Cart", label: "Cart: opening line", text: "Here is your cart." },
  // The cart (Abraham, Nov 19 and 22, 2026): "For {date}, {Qnt} {item}, and {Qnt} {item}." one line per rental day
  cart_day: { group: "Cart", label: "Cart: one rental day (each item with its number; and before the second item on)", text: "For {date}, {items}.", vars: ["date", "items"] },
  cart_total: { group: "Cart", label: "Cart: rental total", text: "Your rental total is {total}, plus delivery and sales tax.", vars: ["total"] },
  cart_options: { group: "Cart", label: "Cart options (then the shared star line; no cart line)", text: "To check out, press 1. To keep shopping, press 2. To remove an item from your cart, press 3. To refresh your cart and start over, press 4." },
  // Remove an item (box 29b and 29a, Abraham, Nov 22, 2026)
  remove_count_one: { group: "Cart", label: "Remove an item: one item in the cart (You have in your cart, then the shared piece one, item)", text: "You have in your cart one, item.", parts: ["remove_count#1", "piece:one_item"] },
  remove_count: { group: "Cart", label: "Remove an item: how many items", text: "You have in your cart {amount} items.", vars: ["amount"] },
  remove_item: { group: "Cart", label: "Remove an item: one line per item", text: "To remove the {item}, press {key}.", vars: ["item", "key"] },
  remove_item_date: { group: "Cart", label: "Remove an item: the same item on two days (with its date)", text: "To remove {item} for {date}, press {key}.", vars: ["item", "date", "key"] },
  remove_qty: { group: "Cart", label: "Remove an item: more than one of it", text: "You have {qty} {item}.", vars: ["qty", "item"] },
  remove_enter: { group: "Cart", label: "Remove an item: how many to remove", text: "Using your keypad, please enter the amount you would like to remove." },
  removed: { group: "Cart", label: "Item removed", text: "Successfully removed from your cart: {qty} {item} for {date}.", vars: ["qty", "item", "date"] },
  cart_updated: { group: "Cart", label: "Item removed: the updated cart (then the cart from its date line)", text: "Here is your updated cart." },
  // Abraham y, Nov 29, 2026, 12:01 AM ET (exact words): Sola PhonePay did not pick up, or took the card but gave neither
  // approved nor declined (and a second look in Sola found nothing): key 1 texts the payment link; no key, the call ends
  card_not_confirmed: { group: "Pay by card (Sola PhonePay)", label: "Card payment not confirmed", text: "We apologize, but we are unable to process your payment at this time. Your items have been reserved for you. A customer service representative will contact you shortly to complete your order. To receive a secure payment link by text message instead, please press 1 now. We are sorry for the inconvenience, and we are working to make sure this does not happen again. Thank you for your understanding, and thank you for calling Hup Up Attractions." },
  // Abraham y, Nov 27, 2026, 10:30 AM ET (exact words, for the website and the hotline); key 7 after the hours
  // P15 (Abraham, Dec 3, 2026, 8:35 PM, confirmed 9:30 PM ET): the approved delivery charges line with the current Admin
  // prices; the fixed words are its recorded pieces (delivery_charges_live#1 ...), each price the recorded number clips
  delivery_charges_live: { group: "Welcome & main menu", label: "Delivery charges with the current Admin prices (key 7; pieces and number clips)", text: "Delivery charges, one charge per order: Bounce houses: {bkj} in Kiryas Joel, {bout} outside Kiryas Joel. Laser tag: {lkj} in Kiryas Joel, {lout} outside Kiryas Joel. Paddle boats: {pkj} in Kiryas Joel, {pout} outside, plus {boat} for each extra boat. Ocean balls: free delivery. Orders with laser tag pay the laser tag price.", vars: ["bkj", "bout", "lkj", "lout", "pkj", "pout", "boat"] },
  delivery_charges_live_p14: { group: "Welcome & main menu", pending: true, label: "Delivery charges with ocean balls alone (P14; draft, waiting for Abraham; Admin key7OceanLineP14)", text: "Delivery charges, one charge per order: Bounce houses: {bkj} in Kiryas Joel, {bout} outside Kiryas Joel. Laser tag: {lkj} in Kiryas Joel, {lout} outside Kiryas Joel. Paddle boats: {pkj} in Kiryas Joel, {pout} outside, plus {boat} for each extra boat. Ocean balls with a bounce house: free delivery. Ocean balls alone: the bounce house delivery charge. Orders with laser tag pay the laser tag price.", vars: ["bkj", "bout", "lkj", "lout", "pkj", "pout", "boat"] },
  delivery_charges_live_noboat: { group: "Welcome & main menu", pending: true, label: "Delivery charges when there is no extra-boat charge (draft, waiting for Abraham; Admin key7NoBoatLine)", text: "Delivery charges, one charge per order: Bounce houses: {bkj} in Kiryas Joel, {bout} outside Kiryas Joel. Laser tag: {lkj} in Kiryas Joel, {lout} outside Kiryas Joel. Paddle boats: {pkj} in Kiryas Joel, {pout} outside. Ocean balls: free delivery. Orders with laser tag pay the laser tag price.", vars: ["bkj", "bout", "lkj", "lout", "pkj", "pout"] },
  delivery_charges: { group: "Welcome & main menu", label: "Delivery charges (key 7, after the hours)", text: "Delivery charges, one charge per order: Bounce houses: $10 in Kiryas Joel, $15 outside Kiryas Joel. Laser tag: $15 in Kiryas Joel, $20 outside Kiryas Joel. Paddle boats: $10 in Kiryas Joel, $15 outside, plus $5 for each extra boat. Ocean balls: free delivery. Orders with laser tag pay the laser tag price." },
  voicemail_off: { group: "Voicemail", label: "Voicemail switched off, and the main voicemail too (then the call ends)", text: "Sorry, we are not able to take a message right now. Please call us back during our business hours. Thank you for calling Hup Up Attractions." }, // Abraham y, Nov 27, 2026, 10:34 AM ET
  clear_cart_confirm: { group: "Cart", label: "Cart key 4: the warning before the cart is cleared", text: "This will remove every item from your cart." }, // Abraham y, Nov 27, 2026, 10:31 AM ET
  // PH-02 (Dec 2, 2026): cart key 4 options (Admin "cartKey4Mode"); drafts, waiting for Abraham's exact words
  clear_cart_press1: { group: "Cart", pending: true, label: "Cart key 4: press 1 to clear (draft, waiting for Abraham)", text: "To clear your cart, press 1. To keep your cart, press star." },
  remove_all_option: { group: "Cart", pending: true, label: "Cart key 4 as the remove list: the last choice, remove everything (draft, waiting for Abraham)", text: "To remove every item, press {key}.", vars: ["key"] },
  cart_cleared: { group: "Cart", label: "Cart emptied (cart key 4: the cart was just cleared)", text: "Your cart has been cleared. It is now empty. Let us start shopping." } /* Nov 30, 10:19 PM ET: no short forms */, // Abraham, Nov 26, 2026, 11:32 PM; words Nov 27, 12:01 AM
  cart_expired: { group: "Cart", label: "Cart timed out", text: "Sorry, your cart timed out. Let us start again." },

  // Checkout
  ask_name: { group: "Checkout", label: "Ask for name", text: "Let us complete your booking. Please say your first and last name after the tone." }, // Abraham, Nov 24, 2026 (approved, word for word)
  ask_address: { group: "Checkout", label: "Ask for address", text: "Thanks! Now please say the delivery address, with the house number, street, and town." },
  // Delivery address in steps (Abraham, Nov 17, 2026; replaces the single address question, box 32). Step 1 and the
  // retry line are approved; steps 2 to 7 are drafts: the steps run on preview only until he approves them.
  addr_street: { group: "Checkout", label: "Address step 2 - street name (say it after the tone; then type_hint)", text: "Please say the street name of the delivery address after the tone." }, // Abraham, Nov 24, 2026: then type_hint (9 types it, star goes back)
  retry_spoken: { group: "Checkout", label: "Any spoken answer not understood (approved; the step's own line is not repeated)", text: "Sorry, we did not catch that. Please try again." },
  addr_house: { group: "Checkout", label: "Address step 1 - house number", text: "Now, with your keypad, please enter the house number." },
  pound_done: { group: "Checkout", label: "Shared - When you are done, press pound", text: "When you are done, press pound." },
  // The street step (Abraham, Nov 24, 2026, final): search the street by voice or keypad in the zip's street list
  addr_street_menu: { group: "Checkout", label: "Address street step - voice or keypad search", text: "To search for the street name by voice, press 1. To search it with your keypad, press 2." },
  // P20 (Abraham, Dec 3, 2026, 11:57 to 11:58 PM ET, approved, exact; Hark recorded each in Puck): the street keypad
  // search. A row is street_row_for, the street name in the Puck voice, then street_row_press_N.
  street_search_start: { group: "Checkout", label: "Street keypad search (P20): the first four letters", text: "Please enter the first four letters of the street name, then press pound." },
  street_row_for: { group: "Checkout", label: "Street keypad search (P20): start of a street row (piece before the street name)", text: "For" },
  street_row_press_1: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 1 (piece after the street name)", text: "press one." },
  street_row_press_2: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 2 (piece after the street name)", text: "press two." },
  street_row_press_3: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 3 (piece after the street name)", text: "press three." },
  street_row_press_4: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 4 (piece after the street name)", text: "press four." },
  street_row_press_5: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 5 (piece after the street name)", text: "press five." },
  street_row_press_6: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 6 (piece after the street name)", text: "press six." },
  street_row_press_7: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 7 (piece after the street name)", text: "press seven." },
  street_row_press_8: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 8 (piece after the street name)", text: "press eight." },
  street_row_press_9: { group: "Checkout", label: "Street keypad search (P20): end of a street row, key 9 (piece after the street name)", text: "press nine." },
  // Dec 4, 2026 open questions: DRAFTS (pending) until Abraham approves the exact words; each behind its Admin switch (off)
  street_search_more_letters: { group: "Checkout", pending: true, label: "Street keypad search (P20): more than nine streets match (draft, waiting for Abraham; Admin streetMoreLettersLine)", text: "More than nine streets start with those letters. Please type one more letter." },
  ocean_price_changed: { group: "Cart", pending: true, label: "Ocean balls: the new price after the balloon was removed (draft, waiting for Abraham; Admin oceanPriceChangeLine)", text: "Your {item} are now {price}, the price when booked without a bounce house.", vars: ["item", "price"] },
  street_search_none_found: { group: "Checkout", label: "Street keypad search (P20): no street found (1 = letters again, 2 = by voice)", text: "We could not find a street that starts with those letters. To try again, press 1. To search by voice, press 2." },
  street_keys_intro: { group: "Checkout", label: "Street keypad search - first four letters (draft)", text: "Please enter the first four letters of the street name, then press pound.", pending: true },
  street_pick_item: { group: "Checkout", label: "Street keypad search - one of several streets (draft)", text: "For {street}, press {key}.", vars: ["street", "key"], pending: true },
  street_none: { group: "Checkout", label: "Street keypad search - no street found (draft)", text: "We could not find a street that starts with those letters. To try again, press 1. To search by voice, press 2.", pending: true },
  // Unit question for an address not in the directory (Abraham, Nov 24, 2026, 8:38 PM, approved)
  addr_unit_ask: { group: "Checkout", label: "Unit question (address not in the directory): has a unit, press 1; not, press 2", text: "If this address has a unit number, press 1. If not, press 2." },
  addr_unit: { group: "Checkout", label: "Address step 3 - unit number", text: "Thanks, with your keypad, please enter the unit number." },
  addr_unit_skip: { group: "Checkout", label: "Address step 3 - no unit, press pound to skip", text: "If there is no unit number, press pound to skip." },
  addr_zip: { group: "Checkout", label: "Slot C - Zip menu, all towns, press 1 to 7 (one take)", text: "For Monroe, New York, one zero nine five zero, press 1. For Highland Mills, New York, one zero nine three zero, press 2. For Chester, New York, one zero nine one eight, press 3. For Washingtonville, New York, one zero nine nine two, press 4. For Central Valley, New York, one zero nine one seven, press 5. For Harriman, New York, one zero nine two six, press 6. To enter a different zip code, press 7." },
  addr_zip_enter: { group: "Checkout", label: "Address step 4: enter a zip code", text: "Please enter the 5-digit zip code. When you are finished, please press pound." },
  addr_zip_bad: { group: "Checkout", label: "Address step 4: zip code not valid", text: "The zip code you entered is not valid. Please try again." },
  addr_outside: { group: "Checkout", label: "Address step 5 - outside service area", text: "We are sorry, we do not deliver to this area. We deliver only in Orange County, New York. To enter a different zip code, press 1." },
  addr_not_found: { group: "Checkout", label: "Address step 5: address not found (back to the house number)", text: "We are sorry, we could not find that address. Please try again." },
  // Step 6 (Abraham, Nov 22, 2026, final): the address is read live between the recorded lines
  // Phone-number address lookup (Abraham, Nov 23, 2026, approved): on preview until he approves the test call
  lookup_intro: { group: "Checkout", label: "Lookup screen 1: Next, we need the delivery address.", text: "Next, we need the delivery address." },
  lookup_options: { group: "Checkout", label: "Lookup screen 1: the three choices", text: "To look it up with the number you are calling from, press 1. To look it up with a different phone number, press 2. To enter the address manually, press 3." },
  lookup_hold: { group: "Checkout", label: "Lookup: Please hold a moment while we look up the address.", text: "Please hold a moment while we look up the address." },
  lookup_phone_enter: { group: "Checkout", label: "Lookup: enter a 10-digit phone number", text: "Please enter a 10-digit phone number, starting with the area code." },
  phone_invalid: { group: "Checkout", label: "Lookup: phone number not valid", text: "The phone number you entered is not valid. Please try again." },
  lookup_one: { group: "Checkout", label: "Lookup found: Here is the name and address we found for this phone number.", text: "Here is the name and address we found for this phone number." },
  lookup_many: { group: "Checkout", label: "Slot A - Shared number found: Here is what we found for this phone number.", text: "Here is what we found for this phone number." },
  lookup_for: { group: "Checkout", label: "Shared number found: For {last name}, {first name}, before each family (the name is said live)", text: "For {name},", vars: ["name"] },
  lookup_many_options: { group: "Checkout", label: "Slot B - Shared number found, one take: To try a different phone number, press 3. To enter the address manually, press 4.", text: "To try a different phone number, press 3. To enter the address manually, press 4." },
  lookup_press: { group: "Checkout", label: "Lookup found (shared number): press {key} after each family", text: "press {key}.", vars: ["key"] },
  lookup_try: { group: "Checkout", label: "Lookup: To try a different phone number, press {key}", text: "To try a different phone number, press {key}.", vars: ["key"] },
  lookup_manual: { group: "Checkout", label: "Lookup: To enter the address manually, press {key}", text: "To enter the address manually, press {key}.", vars: ["key"] },
  lookup_none: { group: "Checkout", label: "Lookup not found: We could not find an address for this phone number.", text: "We could not find an address for this phone number." },
  addr_rb_intro: { group: "Checkout", label: "Address step 6 - Here is the address you entered", text: "Here is the address you entered." },
  addr_rb_address: { group: "Checkout", label: "Address step 6 - the address (live: house, street, unit, town New York, zip)", text: "{address}.", vars: ["address"] },
  addr_rb_correct: { group: "Checkout", label: "Address step 6 - If that is correct, press 1", text: "If that is correct, press 1." },
  addr_rb_again: { group: "Checkout", label: "Address step 6 - To enter the address again, press 2", text: "To enter the address again, press 2." },
  addr_price: { group: "Checkout", label: "Step 7 - Delivery to {town} is {price}", text: "Delivery to {town} is {price}.", vars: ["town", "price"] },
  addr_saved: { group: "Checkout", label: "Step 7 - Thank you. Your delivery address has been saved.", text: "Thank you. Your delivery address has been saved." },
  // Abraham, Nov 15, 2026: optional directions for the driver after the address (drafts for his OK)
  // Box 34 (Abraham, Nov 21, 2026, 23:26 and 23:27; Nov 24, 20:51): delivery instructions as a recorded message
  box34_menu: { group: "Checkout", label: "Box 34: delivery instructions menu", text: "To add any special delivery instructions, press 1. To skip, press pound. To go back, press star." },
  site_surface: { group: "Checkout", pending: true, label: "Site question: the setup surface (new plan RS 10.3; draft, waiting for Abraham)", text: "Where will the rental be set up? For grass, press 1. For concrete, asphalt, or pavers, press 2. For indoors, press 3. If you are not sure, press 4." },
  site_power: { group: "Checkout", pending: true, label: "Site question: power near the setup spot (new plan RS 10.3; draft, waiting for Abraham)", text: "Is there a power outlet near the setup spot? For yes, press 1. For no, press 2. If you are not sure, press 3." },
  // Setup on the phone (Abraham, Tue Dec 1, 2026, 4:38-4:44 PM ET; corrected 4:46 PM ET, approved word for word):
  // replaces box34_menu when the Owner's Setup service is active (Admin > Services); {price} = Setup's price for this
  // order (first item + each additional item, Outside KJ extra outside Kiryas Joel), recorded in two pieces around it
  box34_setup_menu: { group: "Checkout", label: "Box 34 with setup: delivery instructions (key 1), add setup (key 2), star back, pound skip", text: "To add any special delivery instructions, press 1. To add setup for {price}, press 2. To go back, press star. To skip, press pound.", vars: ["price"] },
  // Abraham, Dec 1, 2026 (correction 2): after setup is added, Box 34 again without the setup option (its own slot)
  box34_setup_added: { group: "Checkout", label: "Box 34 after setup is added: delivery instructions (key 1), star back, pound skip", text: "To add any special delivery instructions, press 1. To go back, press star. To skip, press pound." },
  box34_record: { group: "Checkout", label: "Box 34 after key 1: leave the message after the tone (then the shared pound_done line)", text: "Please leave a clear and detailed message with all your delivery instructions after the tone." },
  box34_thanks: { group: "Checkout", label: "Box 34 after pound: saved", text: "Thank you. We have saved your delivery instructions." },
  // Abraham, Nov 25, 2026, 12:08: its own short line after box 34, right before box 56 (not part of box 35)
  almost_done: { group: "Checkout", label: "After box 34, right before box 56", text: "Almost done!" },
  // Box 35 (Abraham, Nov 25, 2026, 11:51): after a paid phone card payment, right after box 148 (no star on this screen)
  box35_receipt: { group: "Pay by card (Sola PhonePay)", label: "Box 35: receipt by email, after the payment is approved (1 = the email steps, pound = skip)", text: "To receive a receipt by email, press 1. To skip, press pound." },
  // Menu 2 (Abraham, Nov 24, 2026, 20:56): one line right after the address is confirmed; town and price are live parts
  addr_saved_price_two: { group: "Checkout", label: "Menu 2: address saved, exactly 2 items (first item and second item prices)", text: "Your delivery address has been saved, delivery to {town} is {price} for the first item, and {extra} for the second item.", vars: ["town", "price", "extra"] },
  addr_saved_price_more: { group: "Checkout", label: "Menu 2: address saved, 3 or more items (first item and each additional item)", text: "Your delivery address has been saved, delivery to {town} is {price} for the first item, and {extra} for each additional item.", vars: ["town", "price", "extra"] },
  addr_saved_price: { group: "Checkout", label: "Menu 2: address saved, delivery to {town} is {price}", text: "Your delivery address has been saved, delivery to {town} is {price}.", vars: ["town", "price"] },
  addr_saved_free: { group: "Checkout", pending: true, label: "Menu 2: address saved, delivery is free (ocean balls only; draft, waiting for Abraham; PH-22)", text: "Your delivery address has been saved, delivery to {town} is free.", vars: ["town"] },
  ask_directions: { group: "Checkout", label: "Ask for delivery directions (optional)", text: "Is there anything our delivery team should know, like a gate code, where to park, or where to set up? Please say it now.", pending: true },
  directions_saved: { group: "Checkout", label: "Delivery directions saved", text: "Thank you, we saved that for our delivery team.", pending: true },
  // Abraham, Nov 15, 2026: payment can never be skipped; no texts and no email means the email is required
  ask_email_required: { group: "Checkout", label: "Ask for email (required: no texts)", text: "To send your secure payment link, we need your email address. Please say your email address, like john at gmail dot com." },
  // New plan 9A item 5 (Dec 2, 2026): the questions when Admin sets them to keypad only. WAIT for Abraham's words
  ask_name_keypad: { group: "Checkout", label: "Ask for name, keypad only (when Admin sets the name to keypad only). WAITS for Abraham's OK", text: "Let us complete your booking. Please type your first and last name on your keypad.", pending: true },
  ask_email_keypad: { group: "Checkout", label: "Ask for email, keypad only (when Admin sets the email to keypad only). WAITS for Abraham's OK", text: "Almost done! Please type your email address for your receipt on your keypad.", pending: true },
  ask_email: { group: "Checkout", label: "Ask for email", text: "Almost done! Please say your email address for your receipt, like john at gmail dot com. Or press pound to skip." },
  // Call recording notice (Abraham O): PROPOSED wording, not approved yet; plays only if the Owner turns recording on.
  recording_notice: { group: "Welcome & main menu", label: "Call recording notice (after the greeting; plays only when call recording is on)", text: "This call may be monitored or recorded for quality and training purposes." },
  // Keypad typing (Abraham L; proposed wording approved under P, Nov 8, 2026)
  // Abraham, Nov 17, 2026: every question that asks for information ends with this; pound ends the answer. Approved
  // with "please" added.
  press_pound_done: { group: "Checkout", label: "After every information question: press pound when finished", text: "When you are finished, please press pound." },
  type_hint: { group: "Checkout", label: "Typing: how to switch (after every spoken question)", text: "To type it with your keypad, press 9." }, // Abraham, Nov 24, 2026
  type_instructions: { group: "Checkout", label: "Typing: how to type", text: "Press 2 once for A, twice for B, three times for C, and so on for all keys. If two letters in a row use the same key, press star between them. To type a number, press the key one more time. To go back, press star twice. Press 0 once for a space, and twice for number 0. Press 1 once for number 1, twice for a dot, three times for a dash, and four times for an underscore. When you are finished, press the pound key." }, // Abraham, Nov 24, 2026, word for word (the one decoder: multitap.ts)
  type_email_symbols: { group: "Checkout", label: "Typing: email symbols", text: "For a dot, press 1 once. For the at sign, press 1 twice." },
  typed_back: { group: "Checkout", label: "Typing: read back", text: "You typed: {value}.", vars: ["value"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  heard: { group: "Checkout", label: "Read back what we heard", text: "I heard: {value}.", vars: ["value"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  // ONE shared did-not-catch line (Abraham, Nov 22, 2026): name, address, email, keypad typing, catalog email part
  field_unclear: { group: "Checkout", label: "Shared: did not catch it (name, address, email, typing, catalog email)", text: "Sorry, I did not catch that. Let us try again." } /* Nov 30, 10:19 PM ET: no short forms */,
  email_unclear: { group: "Checkout", label: "Didn't catch the email", text: "Sorry, I could not quite catch that email. Let us try that again." },
  email_skip: { group: "Checkout", label: "Skipping email", text: "No problem, we will skip the email." },
  field_trouble: { group: "Checkout", label: "Having trouble hearing", text: "I am having a little trouble hearing you." },
  phone_confirm: { group: "Checkout", label: "Confirm texting number", text: "We will text your secure payment link to the number you are calling from, ending in {last4}. Press 1 to use this number, or 2 to enter a different one.", vars: ["last4"] },
  phone_enter: { group: "Checkout", label: "Type a cell number", text: "Sure thing! Please type your 10 digit cell phone number, starting with the area code." },
  phone_bad: { group: "Checkout", label: "Bad phone number", text: "Hmm, that does not look like a 10 digit number. Let us try again." },
  // Box 48 (Abraham, Nov 25, 2026): "We have {number}." (digits one at a time), then the box 144 ending recording
  phone_heard: { group: "Checkout", label: "Box 48: We have {number} (then: If that is correct, press 1. To enter a different number, press 2.)", text: "We have {number}.", vars: ["number"] },
  thanks_order: { group: "Checkout", label: "Order placed", text: "You are all set, {name}! Your order number is {number}.", vars: ["name", "number"] },
  link_sent: { group: "Checkout", label: "Payment link texted (Abraham, Nov 13, 2026)", text: "We just texted you a secure payment link. Your party rentals are saved for {minutes} minutes while you pay. After that, they go back into stock, and you will need to book them again.", vars: ["minutes"] },
  link_failed: { group: "Checkout", label: "Couldn't text the link", text: "We could not send the text, so someone from our team will call you back shortly to finish up." },
  // Hotline A item 56 (Dec 2026): the payment link by EMAIL could not be sent (link_failed says "the text"). Waits for
  // Abraham's OK; until then nothing is said there on the live line (the Owner is still emailed to call back)
  // Deep check item 56 (Abraham, Dec 1, 2026, 5:00 PM ET): the payment link email failed: the order is put On Hold, the
  // Owner alerted, and the caller is offered to pay now on the call (PhonePay). The words wait for Abraham's exact text
  // and Hark's recording: hidden (never played, the offer not made) until then; the line below is a placeholder
  // P6 (Abraham, Dec 3, 2026, exact words, approved): Hark uploads the recording to this slot
  email_failed_pay_now: { group: "Checkout", label: "Payment link email failed: pay now on the call with a card (key 1)", text: "We could not send you the link by email right now, but your order is saved and on hold for you. To pay now with our easy automated payment system, press 1." },
  // Pricing audit PA-10 (Dec 3, 2026): which discount was used. Drafts waiting for Abraham's words; played only when the
  // Owner picks it in Admin (phoneSaysWhichDiscount), and never on the live phone while waiting
  which_discount_used: { group: "Checkout", pending: true, label: "Which discount was used (draft, waits for Abraham's words)", text: "We used {name} on your order, the biggest saving for you.", vars: ["name"] },
  which_discount_left_out: { group: "Checkout", pending: true, label: "Another discount could not be added (draft, waits for Abraham's words)", text: "Only one discount can be used per order, so the other discount was not added." },
  link_failed_email: { group: "Checkout", pending: true, label: "Could not email the payment link (waits for Abraham's OK)", text: "We could not send the email, so someone from our team will call you back shortly to finish up." },
  goodbye_order_days: { group: "Checkout", label: "Old goodbye after ordering several days (no longer played after payment, Nov 26, 2026)", text: "We will deliver and pick up on the days you chose. Thanks so much for choosing Hup Up Attractions. Have an amazing party, bye for now!" },
  goodbye_order: { group: "Checkout", label: "Old goodbye after ordering (no longer played after payment, Nov 26, 2026)", text: "We will deliver on {date} and pick up on {pickup}. Thanks so much for choosing Hup Up Attractions. Have an amazing party, bye for now!", vars: ["date", "pickup"] },

  // Text message consent (A2P 10DLC). The exact text spoken is stored with every consent record.
  // Box 49 (Abraham, Nov 24, 2026): the only line; key 1 agrees, no key 2, no long disclosure (the first text carries it)
  consent_transactional: {
    group: "Text message consent",
    label: "Box 49: text updates about your reservation (press 1)",
    text: "To receive text updates to your phone number, about your reservation, press 1.",
  },
  consent_tx_thanks: {
    group: "Text message consent",
    label: "Box 49 after key 1: thank you (piece 1, then the number; Abraham, Nov 27, 2026: it ends with the number)",
    text: "Thank you. You will get text updates about your reservation, to {number}.",
    vars: ["number"],
  },
  consent_marketing: {
    group: "Text message consent",
    label: "Ask for promotional texts (marketing)",
    textOnly: true,
    text: "One more question. Would you like to receive promotional text messages from Hup Up Attractions at this number? By agreeing, you also authorize Hup Up Attractions to share your phone number with service providers only as necessary to deliver these messages. Consent is not a condition of purchase. Message and data rates may apply. Message frequency varies. You can reply STOP to opt out, or HELP for help, at any time. To agree, press 1. To skip, press 2.",
  },
  consent_marketing_v2: {
    group: "Text message consent",
    label: "Ask for promotional texts, long version (no longer played; replaced by the keys-only steps)",
    textOnly: true,
    text: "One more question. Would you like promotional text messages from Hup Up Attractions at this number: seasonal offers, discount codes, and rental deals, up to 5 per calendar year? If you say yes, we will text you a confirmation, and you will be signed up only after you reply YES to that text within 24 hours. Agreeing is never required to book or buy. Message and data rates may apply. You can reply NOPROMO to stop promos, STOP to stop all texts, or HELP for help, at any time. To get the confirmation text, press 1. To skip, press 2.",
  },
  consent_marketing_sent: {
    group: "Text message consent",
    label: "Promotional confirmation text sent (SMS v3)",
    text: "Thank you. We just texted you a confirmation. Reply YES to that text within 24 hours to sign up for promotional texts.",
  },
  // Promo texts by phone, keys only (Abraham, Nov 10, 2026): replaces consent_marketing_v2, which is no longer played.
  // Abraham, Nov 26, 2026 (approved): asked after a paid order, before the goodbye; 1 = promotional texts only
  // Abraham, Nov 26, 2026, 15:00 ET (exact words, recording approved): replaces the earlier Line 8 (no pound key any more)
  paid_promo_offer: { group: "Promo texts by phone (keys only)", label: "After payment, Line 8 (step 1): seasonal offers by text. 1 signs up; any other key or no key moves on to the goodbye", text: "To stay informed, join our seasonal offers by text. You will never miss a deal, a special, or a new rental, with up to 5 messages a year. To sign up, press 1. To stop, you can reply stop at any time." },
  // Abraham, Nov 26, 2026, 15:00 ET (exact words, recording approved): after the number is chosen, then Line 7
  promo_joined: { group: "Promo texts by phone (keys only)", label: "After payment, Line 8 (step 3): joined the seasonal offers (then Line 7 and the call ends)", text: "You have now joined our seasonal offers! You will stay informed about new rentals and special deals. Thank you!" },
  // Box 30, the cart hold ran out (Abraham, Nov 26, 2026, 13:11 ET, approved word for word; Puck until recorded)
  cart_hold_check: { group: "Checkout", label: "Box 30: cart hold ran out, a caller with items who stopped responding (any key = keep the items, back to the same step)", text: "It sounds like we got disconnected. To keep the items in your cart, press any key to continue." },
  cart_hold_released: { group: "Checkout", label: "Box 30: no key, the items are released (then the two goodbye pieces)", text: "The items in your cart will now be released. You can call us back at any time." },
  goodbye_thanks_calling: { group: "Checkout", label: "Goodbye before payment, piece 1 (a cut of the main-menu greeting)", text: "Thank you for calling Hup Up Attractions" },
  goodbye_bye_for_now: { group: "Checkout", label: "Goodbye before payment, piece 2", text: "Bye for now!" },
  // Hotline A item 2 (Dec 1, 2026): WAITS for Abraham's words (plays nothing until approved). Charged, but an item was
  // booked by someone else at the same moment (Needs attention); then the before-payment goodbye
  paid_not_booked: { group: "Checkout", pending: true, label: "Paid, but an item was booked by someone else at the same time (Needs attention), before the goodbye. WAITS for Abraham's OK", text: "We received your payment, but an item in your order was booked by someone else at the same time. A customer service representative will contact you shortly." },
  // Abraham, Nov 29, 2026, 10:38 PM (final): plays after the delivery date and time on delivery bookings only (never
  // pickup-only). The same words as the confirmation texts and emails (delivery-someone-home.ts). Hark records it.
  delivery_someone_home: { group: "Checkout", label: "Delivery bookings: someone home (reminds the customer that someone must be home when we deliver; plays on delivery bookings only)", text: DELIVERY_SOMEONE_HOME },
  // Abraham, Nov 29, 2026, 10:45 PM (approved): the Mutze Shabbes delivery line; {time} = Rabbeinu Tam + the Admin
  // minutes (150 to start), rounded to 5 minutes (staff-mutze.ts mutzeDeliveryAt), then delivery_someone_home
  // Hark for Abraham, Nov 30, 2026, 1:04 AM ET (final, one recording): a Saturday picked when Mutze Shabbes is offered
  // for it (Chanukah, Chol Hamoed; regular weeks only with the Offers switch On): this line with the delivery clock
  // time, then delivery_someone_home; no key
  saturday_mutze_notice: { group: "Booking by item (key 1)", label: "Saturday picked, Mutze Shabbes offered: we deliver Mutze Shabbos (one recording; the time is spoken after it; the someone-home line plays once at the end of a paid call, not here)", text: "We are closed on Shabbes. We will deliver your rental on Mutze Shabbes, about two and a half hours after the zman, at {time}.", vars: ["time"] },
  mutze_delivery_lead: { group: "Checkout", label: "Mutze Shabbes delivery time (retired Dec 1: the phone says the Saturday Mutze Shabbes line instead)", text: "We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.", vars: ["time"] }, // Abraham, Nov 30, 2026, 3:01 PM ET (approved, exact): Mutze said once; {time} spoken live, then a period
  disconnect_check: { group: "Checkout", label: "Disconnect check: a caller with items in the cart was silent (any key = back to the same step; no key = the disconnect line and the call ends)", text: "It sounds like we got disconnected. To continue, press any key." },
  disconnect_goodbye: { group: "Checkout", label: "After payment, Line 7: the last line of a paid call, after Line 8 (never on silent or dropped calls)", text: "We look forward to serving you again. You can call us back at any time. Thank you for choosing Hup Up Attractions! Bye for now!" },
  promo_ask: { group: "Promo texts by phone (keys only)", label: "Step 1: after the order", text: "To get seasonal offers, discounts, and deals by text, up to 5 a year, press 1." },
  promo_which: { group: "Promo texts by phone (keys only)", label: "Step 2: which number", text: "To get texts at the number you are calling from, press 1. To use a different phone number, press 2." },
  promo_enter: { group: "Promo texts by phone (keys only)", label: "Step 3: enter a number", text: "Please enter the 10-digit mobile number. When you are finished, please press pound." },
  promo_heard: { group: "Promo texts by phone (keys only)", label: "Step 3: read the number back", text: "You entered {number}.", vars: ["number"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  promo_bad: { group: "Promo texts by phone (keys only)", label: "Step 3: not 10 digits", text: "Sorry, that number did not work. Please try again." },
  promo_final: { group: "Promo texts by phone (keys only)", label: "Final line", text: "Thanks! We just sent a text. Reply YES within 24 hours to finish signing up." },
  promo_disclosure: { group: "Promo texts by phone (keys only)", label: "Disclosure line (right after the Final line)", text: "Message and data rates may apply, and you are signed up only after you reply YES to our confirmation text." },
  consent_unclear: { group: "Text message consent", label: "Didn't understand the answer", text: "Sorry, I did not get that. Please press 1 for yes, or 2 for no." },
  // Deep check Dec 2 item 20: the texting number from Admin (textingNumber), digit by digit; draft for Abraham, played
  // only when Admin's texting number is not the one the approved line says
  consent_stopped_number: { group: "Text message consent", label: "Number replied STOP before, with the texting number from Admin (draft for Abraham; plays only when the texting number changes)", text: "This number has opted out of our messages. To get messages again, text the word START to {number}.", vars: ["number"], pending: true },
  consent_stopped: { group: "Text message consent", label: "Number replied STOP before", text: "This number has opted out of our messages. To get messages again, text the word START to 8 4 5 4 1 5 7 5 8 5." }, // approved Nov 24, 2026, 8:38 PM (one recording)
  // Lookup screen 1, key 4 (Abraham, Nov 25, 2026: approved and recorded); NOT on the menu yet, what it does is pending
  // P36 (Abraham, Dec 3, 2026, 11:16 PM to 11:23 PM ET): the caller identity check before an existing order is heard.
  // DRAFTS (pending) until Abraham approves the exact words; Admin "callerIdCheck" stays on none (today) until then.
  id_house_enter: { group: "Welcome & main menu", pending: true, label: "Caller check (P36): the house number of the order (draft, waiting for Abraham)", text: "Please enter the house number of the delivery address, then press pound." },
  id_other_enter: { group: "Welcome & main menu", pending: true, label: "Caller check (P36): another phone, the order phone number or the house number (draft, waiting for Abraham)", text: "To find your order, please enter the phone number used for the order, or the house number of the delivery address, then press pound." },
  id_phone_needed: { group: "Welcome & main menu", pending: true, label: "Caller check (P36): a house number with several orders, the phone number instead (draft, waiting for Abraham)", text: "Please enter the phone number used for the order, then press pound." },
  id_not_found: { group: "Welcome & main menu", pending: true, label: "Caller check (P36): no order found (draft, waiting for Abraham)", text: "Sorry, we could not find your order." },
  lookup_hall: { group: "Checkout", label: "Lookup screen 1: key 4 hall line (not on the menu yet)", text: "To find an address for a hall, press 4." },
  hall_say: { group: "Checkout", pending: true, label: "Hall lookup: say the name (draft, waiting for Abraham)", text: "Please say the name of the hall." }, // PH-28 (b)
  hall_letters: { group: "Checkout", pending: true, label: "Hall lookup: type the first letters (draft, waiting for Abraham)", text: "Please use the keypad to type the first letters of the hall name, then press pound." }, // PH-28 (d)
  hall_got: { group: "Checkout", pending: true, label: "Hall lookup: the hall found, before its address (draft, waiting for Abraham)", text: "We found {hall}.", vars: ["hall"] }, // PH-28
  hall_press: { group: "Checkout", label: "Hall search: each hall and its key in a list (approved, Abraham, Dec 4, 2026: \"For {hall}, press {zero one}.\")", text: "For {hall}, press {key}.", vars: ["hall", "key"] }, // PH-28 (c); the key is said in words
  hall_list_intro: { group: "Checkout", label: "Hall search: before a list of halls (approved, Abraham, Dec 4, 2026)", text: "Please select the hall for your event." },
  hall_you_chose: { group: "Checkout", label: "Hall search: the read-back, before the hall name and its address (approved, Abraham, Dec 4, 2026)", text: "You chose {hall}.", vars: ["hall"] },
  hall_confirm_end: { group: "Checkout", label: "Hall search: the read-back ending (approved, Abraham, Dec 4, 2026; confirm_ending is not changed)", text: "If this is correct, press 1. To choose another hall, press 2." },
  // P28 (Abraham, Dec 3, 2026, 11:32 PM to 11:45 PM ET): the hall search ways after key 4. Every line here is a DRAFT
  // (pending) until Abraham approves its exact words; until then the hall search stays as today on the live line.
  hall_way_name: { group: "Checkout", pending: true, label: "Hall search (P28): the say-the-name choice (draft, waiting for Abraham)", text: "To say the name of the hall, press {key}.", vars: ["key"] },
  hall_way_letters: { group: "Checkout", pending: true, label: "Hall search (P28): the letters choice (draft, waiting for Abraham)", text: "To search by the first letter of the hall name, press {key}.", vars: ["key"] },
  hall_way_list: { group: "Checkout", pending: true, label: "Hall search (P28): the list of all halls choice (draft, waiting for Abraham)", text: "To hear the list of all halls, press {key}.", vars: ["key"] },
  hall_way_phone: { group: "Checkout", pending: true, label: "Hall search (P28): the hall phone number choice (draft, waiting for Abraham)", text: "To search by the phone number of the hall, press {key}.", vars: ["key"] },
  hall_letter_one: { group: "Checkout", pending: true, label: "Hall search (P28): one press per letter (draft, waiting for Abraham)", text: "Please press the key with the first letter of the hall name." },
  hall_letter_tap: { group: "Checkout", pending: true, label: "Hall search (P28): letters by multi-tap (draft, waiting for Abraham)", text: "Please type the first letter of the hall name. Press a key once for its first letter, twice for its second letter, and so on." },
  hall_letter_next: { group: "Checkout", pending: true, label: "Hall search (P28): more than nine halls, the next letter (draft, waiting for Abraham)", text: "Please type the next letter of the hall name." },
  hall_phone_enter: { group: "Checkout", pending: true, label: "Hall search (P28): type the hall phone number (draft, waiting for Abraham)", text: "Please enter the phone number of the hall, then press pound." },
  hall_none: { group: "Checkout", pending: true, label: "Hall lookup: no hall found (draft, waiting for Abraham)", text: "Sorry, we could not find that hall." }, // PH-28
  dir_same_none: { group: "Checkout", pending: true, label: "Two households at one address: none of these (draft, waiting for Abraham)", text: "If none of these is you, press {key}.", vars: ["key"] }, // PH-29
  consent_marketing_yes: { group: "Text message consent", label: "Signed up for promotional texts", text: "Thank you, you are signed up for promotional texts. We just texted you a confirmation." },
  consent_marketing_no: { group: "Text message consent", label: "Said no to promotional texts", text: "No problem, you will not get promotional texts." },
  // No booking on Shabbes or Yom Tov (Abraham, Nov 14, 2026): the day and time booking opens again
  // The whole hotline on Shabbes and Yom Tov (Abraham, Nov 14, 2026, choice A): drafts for his OK; then the tone, general voicemail
  // Abraham, Nov 26, 2026, 11:51 PM (words approved Nov 27, 12:05 AM): the booking cut-off before Shabbes, in 3 parts:
  // piece 1 (slot shabbes_cutoff_saved#1), the saved-until clock time from the number recordings (time only, no
  // date), piece 2 (slot shabbes_cutoff_saved#2). It ends the call (no other goodbye after it).
  // Abraham y, Nov 27, 2026, 10:33 AM ET: the exact words; two recording slots (shabbes_cutoff_part1, part2) with the time
  // between them, spoken like the other times. The full line below is the computer-voice fallback.
  shabbes_cutoff_saved: { group: "Welcome & main menu", label: "Shabbes cut-off, items saved (part 1, the time, part 2; ends the call)", text: "Shabbes is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Shabbes, on Mutze Shabbes, at {time}. Please call us back right after Shabbes to finish your order. Thank you for calling Hup Up Attractions, and a good Shabbes.", vars: ["time"] },
  // P18 (Abraham, Dec 3, 2026, 9:48 PM ET; exact words approved 9:52 PM ET): the Yom Tov cut-off line with items saved.
  // Never a fixed "Thursday night": {weekday} is the real weekday of the night the closed days end (Yom Tov into Shabbos:
  // Saturday night) and {time} is one hour after the end (src/lib/closing-line.ts yomTovSavedUntil). It plays only with
  // Admin "Yom Tov Cut-Off Line" on "saved"; today the Yom Tov closing line (Dec 1) plays. The line for each weekday
  // below is what plays: piece a for that weekday, the time, piece b (Hark's 8 recordings).
  yomtov_cutoff_saved: { group: "Welcome & main menu", pending: true, label: "Yom Tov cut-off, items saved (the master words, never played; each weekday has its own line below)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, {day} night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["day", "time"] },
  yomtov_cutoff_saved_sunday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Sunday night (piece a Sunday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Sunday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_monday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Monday night (piece a Monday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Monday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_tuesday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Tuesday night (piece a Tuesday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Tuesday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_wednesday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Wednesday night (piece a Wednesday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Wednesday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_thursday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Thursday night (piece a Thursday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Thursday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_friday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Friday night (piece a Friday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Friday night, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_saturday: { group: "Welcome & main menu", label: "Yom Tov cut-off, items saved, ending Mutze Shabbos (piece a Saturday, the time, piece b; ends the call)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Mutze Shabbes, at {time}. Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.", vars: ["time"] },
  yomtov_cutoff_saved_a_sunday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Sunday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Sunday night, at" },
  yomtov_cutoff_saved_a_monday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Monday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Monday night, at" },
  yomtov_cutoff_saved_a_tuesday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Tuesday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Tuesday night, at" },
  yomtov_cutoff_saved_a_wednesday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Wednesday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Wednesday night, at" },
  yomtov_cutoff_saved_a_thursday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Thursday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Thursday night, at" },
  yomtov_cutoff_saved_a_friday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Friday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Friday night, at" },
  yomtov_cutoff_saved_a_saturday: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece a, Saturday (before the time)", text: "Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, Mutze Shabbes, at" },
  yomtov_cutoff_saved_b: { group: "Welcome & main menu", label: "Yom Tov cut-off, piece b (after the time; ends the call)", text: "Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov." },
  // Shabbos / Yom Tov closing line and call-back line (Abraham, Dec 1, 2026, 11:35 PM to 11:46 PM ET, approved, exact;
  // Hark recorded every clip). src/lib/closing-line.ts has the timing.
  closing_line: { group: "Welcome & main menu", label: "Shabbes closing line (a caller in the middle of an order when the phone closes; pieces closing_p1 to p4, the date and the end time from the date and time recordings)", text: "Our orders and payments are closing soon for Shabbes, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Shabbes, {date} at {time}. You can call us back right after Shabbes to finish your order, or we can send you a secure payment link by text or email. The link will open right after Shabbes, and will stay open for two hours, until {end}. To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.", vars: ["date", "time", "end"] },
  // Item 10 (Dec 3, 2026): the closing line when Admin's payment link reopen rule is "next working day" (the link opens
  // when customer service opens on the first open day, not right after Shabbes). Drafts, waiting for Abraham.
  closing_line_nwd: { group: "Welcome & main menu", pending: true, label: "Shabbes closing line when the link opens on the next working day (draft, waiting for Abraham)", text: "Our orders and payments are closing soon for Shabbes, so we are not able to take an order or card payment at this time. Your order is reserved for you until {date} at {time}. You can call us back when our office opens to finish your order, or we can send you a secure payment link by text or email. The link will open when our office opens, and will stay open until {end}. To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.", vars: ["date", "time", "end"] },
  yt_closing_line_nwd: { group: "Welcome & main menu", pending: true, label: "Yom Tov closing line when the link opens on the next working day (draft, waiting for Abraham)", text: "Our orders and payments are closing soon for Yom Tov, so we are not able to take an order or card payment at this time. Your order is reserved for you until {date} at {time}. You can call us back when our office opens to finish your order, or we can send you a secure payment link by text or email. The link will open when our office opens, and will stay open until {end}. To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.", vars: ["date", "time", "end"] },
  closing_p1: { group: "Welcome & main menu", label: "Shabbes closing line, part 1 (before the date)", text: "Our orders and payments are closing soon for Shabbes, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Shabbes," },
  closing_p2_at: { group: "Welcome & main menu", label: "Shabbes closing line, part 2 (between the date and the end time)", text: "at" },
  closing_p3: { group: "Welcome & main menu", label: "Shabbes closing line, part 3 (before the end time again)", text: "You can call us back right after Shabbes to finish your order, or we can send you a secure payment link by text or email. The link will open right after Shabbes, and will stay open for two hours, until" },
  closing_p4: { group: "Welcome & main menu", label: "Shabbes closing line, part 4 (the keys)", text: "To receive a payment link by text or email, press 1 now. To hear this message again, press the star key." },
  closing_p5: { group: "Welcome & main menu", label: "Shabbes closing line, part 5 (after a 2-second pause; then the call ends)", text: "A good Shabbes!" },
  yt_closing_line: { group: "Welcome & main menu", label: "Yom Tov closing line (a caller in the middle of an order when the phone closes; pieces yt_closing_p1 to p4, the date and the end time from the date and time recordings)", text: "Our orders and payments are closing soon for Yom Tov, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Yom Tov, {date} at {time}. You can call us back right after Yom Tov to finish your order, or we can send you a secure payment link by text or email. The link will open right after Yom Tov, and will stay open for two hours, until {end}. To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.", vars: ["date", "time", "end"] },
  yt_closing_p1: { group: "Welcome & main menu", label: "Yom Tov closing line, part 1 (before the date)", text: "Our orders and payments are closing soon for Yom Tov, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Yom Tov," },
  yt_closing_p2_at: { group: "Welcome & main menu", label: "Yom Tov closing line, part 2 (between the date and the end time)", text: "at" },
  yt_closing_p3: { group: "Welcome & main menu", label: "Yom Tov closing line, part 3 (before the end time again)", text: "You can call us back right after Yom Tov to finish your order, or we can send you a secure payment link by text or email. The link will open right after Yom Tov, and will stay open for two hours, until" },
  yt_closing_p4: { group: "Welcome & main menu", label: "Yom Tov closing line, part 4 (the keys)", text: "To receive a payment link by text or email, press 1 now. To hear this message again, press the star key." },
  yt_closing_p5: { group: "Welcome & main menu", label: "Yom Tov closing line, part 5 (after a 2-second pause; then the call ends)", text: "A good Yom Tov!" },
  callback_verify_order: { group: "Welcome & main menu", pending: true, label: "Call-back line: identity check by order number (new plan WF p.5; draft, waiting for Abraham)", text: "To continue with your order, please enter the last four digits of your order number, then press the pound key." },
  callback_verify_house: { group: "Welcome & main menu", pending: true, label: "Call-back line: identity check by house number (new plan WF p.5; draft, waiting for Abraham)", text: "To continue with your order, please enter the house number of the delivery address, then press the pound key." },
  callback_verify_fail: { group: "Welcome & main menu", pending: true, label: "Call-back line: identity check did not match (new plan WF p.5; draft, waiting for Abraham)", text: "Sorry, that does not match our records. Our team will be happy to help you." },
  callback_shabbes: { group: "Welcome & main menu", label: "Call-back line after Shabbes (the same number with an order held by the closing line; 1 = pay it, no key = the main menu)", text: "Welcome back. We kept your order from before Shabbes reserved, and it is still waiting for you. To finish your order and pay, please press 1." },
  callback_yomtov: { group: "Welcome & main menu", label: "Call-back line after Yom Tov (the same number with an order held by the closing line; 1 = pay it, no key = the main menu)", text: "Welcome back. We kept your order from before Yom Tov reserved, and it is still waiting for you. To finish your order and pay, please press 1." },
  shabbes_cutoff_part1: { group: "Welcome & main menu", label: "Shabbes cut-off, part 1 (before the time)", text: "Shabbes is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Shabbes, on Mutze Shabbes, at" },
  shabbes_cutoff_part2: { group: "Welcome & main menu", label: "Shabbes cut-off, part 2 (after the time; ends the call)", text: "Please call us back right after Shabbes to finish your order. Thank you for calling Hup Up Attractions, and a good Shabbes." },
  closed_shabbos_greeting: { group: "Welcome & main menu", label: "Whole hotline on Shabbes: closed greeting (approved Nov 16)", text: "Thank you for calling Hup Up Attractions. We are closed now for Shabbes, and we will be open again on {day} at {time}. Please leave your name, phone number, and a short message after the tone, and we will call you back after Shabbes. Good Shabbes!", vars: ["day", "time"] },
  closed_yomtov_greeting: { group: "Welcome & main menu", label: "Whole hotline on Yom Tov: closed greeting (approved Nov 16)", text: "Thank you for calling Hup Up Attractions. We are closed now for Yom Tov, and we will be open again on {day} at {time}. Please leave your name, phone number, and a short message after the tone, and we will call you back after Yom Tov. Good Yom Tov!", vars: ["day", "time"] },
  // Deep check Dec 2 item 10 (drafts, NOT APPROVED): the closed greetings with the date ("weekday, month ordinal")
  closed_shabbos_greeting_dated: { group: "Welcome & main menu", pending: true, label: "Whole hotline on Shabbes: closed greeting with the date (draft, waiting for Abraham)", text: "Thank you for calling Hup Up Attractions. We are closed now for Shabbes, and we will be open again on {day}, {date}, at {time}. Please leave your name, phone number, and a short message after the tone, and we will call you back after Shabbes. Good Shabbes!", vars: ["day", "date", "time"] },
  closed_yomtov_greeting_dated: { group: "Welcome & main menu", pending: true, label: "Whole hotline on Yom Tov: closed greeting with the date (draft, waiting for Abraham)", text: "Thank you for calling Hup Up Attractions. We are closed now for Yom Tov, and we will be open again on {day}, {date}, at {time}. Please leave your name, phone number, and a short message after the tone, and we will call you back after Yom Tov. Good Yom Tov!", vars: ["day", "date", "time"] },
  // PH-01 (Dec 2, 2026): main menu key 8 options (Admin "mainKey8Action"); drafts, waiting for Abraham's exact words
  // P23 (Hark for Abraham): main menu key 5, the caller's nearest upcoming order (Admin "key5OrderInfo"). Exact words
  // approved Dec 3, 2026, 10:57 PM ET; the changing parts are spoken live (Puck), each fixed part is a slot (oi_a ... oi_f)
  key5_order_paid: { group: "Welcome & main menu", label: "Key 5 order info: the order line, fully paid (approved Dec 3, 2026)", text: "Welcome back! Your upcoming order for {items} is fully paid. It will be delivered on {delivery}, and picked up on {pickup} in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!", vars: ["items", "delivery", "pickup"] },
  key5_order_balance: { group: "Welcome & main menu", label: "Key 5 order info: the order line, balance due (approved Dec 3, 2026)", text: "Welcome back! Your upcoming order for {items} has a balance of {balance} still due. It will be delivered on {delivery}, and picked up on {pickup} in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!", vars: ["items", "balance", "delivery", "pickup"] },
  oi_a: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_a", text: "Welcome back! Your upcoming order for" },
  oi_b: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_b", text: "is fully paid. It will be delivered on" },
  oi_c: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_c", text: "has a balance of" },
  oi_d: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_d", text: "still due. It will be delivered on" },
  oi_e: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_e", text: "and picked up on" },
  oi_f: { group: "Welcome & main menu", label: "Key 5 order info, slot oi_f", text: "in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!" },
  key5_options: { group: "Welcome & main menu", label: "Key 5 order info: the options after the order line (approved, Dec 4, 2026)", text: "To hear your order information again, press 1. To speak with a customer service representative about your order, press 2. To return to the main menu, press star." },
  order_status_offer: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the offer in the main menu", text: "For your order status, press {key}.", vars: ["key"] },
  order_status_order: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the order day and items", text: "Your order for {date} includes {items}.", vars: ["date", "items"] },
  repeat_hint: { group: "Welcome & main menu", pending: true, label: "Repeat key hint after the main menu (draft, waiting for Abraham; Admin phoneRepeatHint, idea #2 Dec 4, 2026)", text: "On any other menu, to hear it again, press {key}.", vars: ["key"] },
  test_call_start: { group: "Welcome & main menu", pending: true, label: "Test call mode: at the start, only to the Owner's test numbers (draft; Admin phoneTestCallAnnounce, idea #15 Dec 4, 2026)", text: "This is a test call. No order will be placed, and nothing will be charged." },
  test_call_no_order: { group: "Welcome & main menu", pending: true, label: "Test call mode: checkout reached, only to the Owner's test numbers (draft, idea #15)", text: "Test call: the order was not placed, and the items were released." },
  test_call_ring: { group: "Welcome & main menu", pending: true, label: "Test call mode: ringing skipped, only to the Owner's test numbers (draft, idea #15)", text: "Test call: this would ring line {key}.", vars: ["key"] },
  holiday_chanukah: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Chanukah (draft, waiting for Abraham; Admin phoneHolidayGreeting, idea #12 Dec 4, 2026)", text: "We wish you a freilichen Chanukah!" },
  holiday_chol_hamoed: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Chol Hamoed (draft, idea #12)", text: "We wish you a good Moed!" },
  holiday_purim: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Purim (draft, idea #12)", text: "We wish you a freilichen Purim!" },
  holiday_lag_baomer: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Lag BaOmer (draft, idea #12)", text: "We wish you a freilichen Lag BaOmer!" },
  holiday_erev_yomtov: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Erev Yom Tov (draft, idea #12)", text: "We wish you a good Yom Tov!" },
  holiday_erev_shabbes: { group: "Welcome & main menu", pending: true, label: "Holiday wish after the greeting: Erev Shabbes, Friday (draft, idea #12)", text: "We wish you a good Shabbes!" },
  zipchk_offer: { group: "Welcome & main menu", pending: true, label: "ZIP check after the key 7 hours (draft, waiting for Abraham; Admin phoneZipCheck, idea #4 Dec 4, 2026): the offer", text: "To check if we deliver to your zip code, press 1." },
  zipchk_enter: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): type the ZIP code", text: "Please enter the five digit zip code." },
  zipchk_yes: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): we deliver there (no charge said)", text: "Yes, we deliver to {town}.", vars: ["town"] },
  zipchk_yes_fee: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): we deliver there, with the charge", text: "Yes, we deliver to {town}. The delivery charge is {fee}.", vars: ["town", "fee"] },
  zipchk_free: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): we deliver there, free", text: "Yes, we deliver to {town}, with no delivery charge right now.", vars: ["town"] },
  zipchk_kj_shared: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): a ZIP code shared by Kiryas Joel and its town", text: "Yes, we deliver to zip code {zip}. The delivery charge is {kj} in Kiryas Joel, and {area} in the rest of {town}.", vars: ["zip", "kj", "area", "town"] },
  zipchk_no: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): we do not deliver there", text: "We do not deliver to zip code {zip}. We deliver in Orange County, New York.", vars: ["zip"] },
  zipchk_invalid: { group: "Welcome & main menu", pending: true, label: "ZIP check (draft, idea #4): not five digits", text: "That is not a five digit zip code." },
  hours_today_open: { group: "Welcome & main menu", pending: true, label: "Key 7 hours today (draft, waiting for Abraham; Admin key7HoursSource today_next, idea #3 Dec 4, 2026): open today", text: "Today, we are open {windows}.", vars: ["windows"] },
  hours_today_closed: { group: "Welcome & main menu", pending: true, label: "Key 7 hours today (draft, idea #3): closed all day today", text: "We are closed today." },
  hours_today_done: { group: "Welcome & main menu", pending: true, label: "Key 7 hours today (draft, idea #3): closed for the rest of today", text: "We are closed for the rest of today." },
  hours_next_open: { group: "Welcome & main menu", pending: true, label: "Key 7 hours today (draft, idea #3): the next open day", text: "We are next open on {day}, {windows}.", vars: ["day", "windows"] },
  order_status_window: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the delivery time window", text: "Delivery is between {from} and {to}.", vars: ["from", "to"] },
  order_status_window_from: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): a delivery time with no end (Mutze Shabbos)", text: "Delivery is from {from}.", vars: ["from"] },
  order_status_paid: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): fully paid", text: "Your order is fully paid." },
  order_status_owed: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the amount owed", text: "There is a balance of {balance} still due.", vars: ["balance"] },
  order_status_signed: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): safety rules signed", text: "The safety rules are signed." },
  order_status_not_signed: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): safety rules not signed", text: "The safety rules are not signed yet." },
  order_status_next_option: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the next order key (only with another order)", text: "To hear your next order, press 3." },
  order_status_pay_option: { group: "Welcome & main menu", pending: true, label: "Order status: pay the amount owed now (draft, waiting for Abraham; Admin phonePayBalance, idea #7 Dec 4, 2026)", text: "To pay the amount owed now, press 4." },
  rs_option: { group: "Welcome & main menu", pending: true, label: "Order status: move the order to another date (draft, waiting for Abraham; Admin phoneReschedule, idea #5 Dec 4, 2026, needs Abraham's approval)", text: "To move this order to another date, press 6." },
  rs_enter: { group: "Welcome & main menu", pending: true, label: "Move the order: type the new date (draft, idea #5)", text: "Please enter the new date, with the month and the day. For example, for December sixth, press 1 2 0 6." },
  rs_free: { group: "Welcome & main menu", pending: true, label: "Move the order: the date is free (draft, idea #5)", text: "That date is available for your whole order. To move your order to {date}, press 1. To choose another date, press 2.", vars: ["date"] },
  rs_not_free: { group: "Welcome & main menu", pending: true, label: "Move the order: the date is not free (draft, idea #5)", text: "{date} is not available for your whole order. Please choose another date.", vars: ["date"] },
  rs_requested: { group: "Welcome & main menu", pending: true, label: "Move the order: request taken, staff confirm (draft, idea #5)", text: "Thank you. We received your request to move your order to {date}. A customer service representative will confirm it with you.", vars: ["date"] },
  rs_moved: { group: "Welcome & main menu", pending: true, label: "Move the order: moved now (draft, idea #5)", text: "Your order is now on {date}. Thank you.", vars: ["date"] },
  add_option: { group: "Welcome & main menu", pending: true, label: "Order status: add an item to this order (draft, waiting for Abraham; Admin phoneAddToOrder, idea #6 Dec 4, 2026, needs Abraham's approval)", text: "To add an item to this order, press 7." },
  add_connect: { group: "Welcome & main menu", pending: true, label: "Add an item: before ringing customer service (draft, idea #6)", text: "Please hold, and a customer service representative will help you add to your order." },
  order_status_options: { group: "Welcome & main menu", pending: true, label: "Order status (draft, waiting for Abraham; Admin phoneOrderStatus, P-A Dec 4, 2026): the options", text: "To hear this order again, press 1. To speak with a customer service representative, press 2. To return to the main menu, press star." },
  cb_offer: { group: "Ringing staff", pending: true, label: "Call back offer while waiting for staff (draft, waiting for Abraham; Admin phoneCallbackOffer, P-B Dec 4, 2026)", text: "To get a call back instead of waiting, press 1." },
  cb_which: { group: "Ringing staff", pending: true, label: "Call back: which number (draft, waiting for Abraham; P-B)", text: "To get the call back at the number you are calling from, press 1. To enter a different number, press 2." },
  cb_saved: { group: "Ringing staff", pending: true, label: "Call back: saved, goodbye (draft, waiting for Abraham; P-B)", text: "Thank you. You keep your place in line, and a customer service representative will call you back as soon as possible. Goodbye." },
  photo_offer: { group: "Browsing", pending: true, label: "Photo by text: the offer on the item screen (draft, waiting for Abraham; Admin phoneTextPhotoTerms, P-C Dec 4, 2026)", text: "To get a photo of this item by text, press {key}.", vars: ["key"] },
  photo_texted: { group: "Browsing", pending: true, label: "Photo by text: sent (draft, waiting for Abraham; P-C)", text: "We just texted you the photo." },
  photo_text_failed: { group: "Browsing", pending: true, label: "Photo by text: could not be sent (draft, waiting for Abraham; P-C)", text: "We could not text the photo right now. You can see it at hup up attractions dot com." },
  msg_item_photo: { group: "Browsing", pending: true, textOnly: true, label: "Photo by text: the text message with the photo (draft, waiting for Abraham; P-C)", text: "Hup Up Attractions: here is the photo of the {item} you asked for. Reply STOP to opt out.", vars: ["item"] },
  msg_missed_call: { group: "Welcome & main menu", pending: true, textOnly: true, label: "Missed-call text (draft, waiting for Abraham; Admin phoneMissedCallText, P-D Dec 4, 2026; only to numbers with order-text consent)", text: "Hup Up Attractions: we are sorry we missed your call. You can book online any time at {link}. Our customer service hours: {hours}. Reply STOP to opt out.", vars: ["link", "hours"] },
  main_key8_schools: { group: "Welcome & main menu", pending: true, label: "Main menu key 8 on the schools line: the line after the main menu (draft, waiting for Abraham)", text: "For schools, corporate events and organizations, press 8." },
  // P33 (Abraham through Hark, Dec 3, 2026, 11:25 PM ET): the main-menu words for "How callers reach new extensions"
  // options 2 and 3. EMPTY on purpose: no words are written or recorded until Abraham fills them in and approves them.
  ext33_menu_key: { group: "Welcome & main menu", pending: true, label: "New extensions, option 2: the main-menu words for the extensions key (empty, waiting for Abraham's words)", text: "" },
  ext33_enter_number: { group: "Welcome & main menu", pending: true, label: "New extensions, option 2: after the key, the words asking for the extension number (empty, waiting for Abraham's words)", text: "" },
  ext33_typed: { group: "Welcome & main menu", pending: true, label: "New extensions, option 3: the main-menu words for typing the extension number (empty, waiting for Abraham's words)", text: "" },
  ext_main_key: { group: "Welcome & main menu", pending: true, label: "Main menu: pound for the added extensions (draft, waiting for Abraham)", text: "If you know your party's extension, press pound." },
  // A175 (Complete Rental System checklist p.29): coupon by phone keypad, drafts waiting for Abraham (Admin phoneCouponOn, Off)
  phone_coupon_offer: { group: "Cart", pending: true, label: "Cart: the coupon line (draft, waiting for Abraham)", text: "To enter a coupon code, press {key}.", vars: ["key"] },
  phone_coupon_enter: { group: "Cart", pending: true, label: "Coupon: type the code (draft, waiting for Abraham)", text: "Please enter your coupon code on the keypad, then press the pound key." },
  phone_coupon_added: { group: "Cart", pending: true, label: "Coupon: added (draft, waiting for Abraham)", text: "Thank you. Your coupon was added to your order." },
  phone_coupon_not_found: { group: "Cart", pending: true, label: "Coupon: not found (draft, waiting for Abraham)", text: "Sorry, we could not find that coupon code." },
  ext_enter_number: { group: "Welcome & main menu", pending: true, label: "Added extensions: type the extension number (draft, waiting for Abraham)", text: "Please enter the extension number, then press pound." },
  ext_submenu_entry: { group: "Welcome & main menu", pending: true, label: "Added extensions small menu: one line for each extension (draft, waiting for Abraham)", text: "For {name}, press {key}.", vars: ["name", "key"] },
  main_key8_submenu: { group: "Welcome & main menu", pending: true, label: "Main menu key 8 as a small menu (draft, waiting for Abraham)", text: "For our catalog, press 1. For schools, corporate events and organizations, press 2." },
  // Main menu key 7 (Abraham, Nov 26, 2026): the customer service hours with Friday, instead of the office hours
  key7_cs_hours: { group: "Welcome & main menu", label: "Main menu key 7: customer service hours with Friday", text: "Our customer service is open Sunday through Thursday, from 11 AM to 2 PM, and at night from 7:30 PM to 10:30 PM. Friday, from 10:30 AM till chatzos." },
  office_closed: { group: "Welcome & main menu", label: "Office closed (after the greeting, only when the office is closed; also key 7)", text: "Our office is closed right now, but you can still book anytime using our automated system." },
  // Abraham, Nov 27, 2026, 12:19 AM: same-day bookings. Draft wording (Abraham is confirming; Hark records): waits for
  // approval on the live line
  same_day_closed: { group: "Date & quantity", label: "Today asked after the same-day cut-off", text: "Sorry, it is too late to book for today. Please choose another day." }, // approved, Abraham y, Nov 27, 2026, 10:10 AM ET
  // Abraham's approved words (Nov 27, 2026, 12:47 AM): one notice naming both ranges, played right after the address is
  // saved on a same-day booking; the after-hours version when customer service is closed (Admin hours)
  same_day_notice_open: { group: "Checkout", label: "Same-day notice - open", text: "Please note, same-day delivery may take a little longer than usual, about two and a half to three and a half hours, and for surrounding areas it may take about three and a half to four and a half hours. If you need it sooner, please call our customer service after the order was placed, and we will do our best to help you." },
  same_day_notice_after: { group: "Checkout", label: "Same-day notice - after hours", text: "Please note, same-day delivery may take a little longer than usual, about two and a half to three and a half hours, and for surrounding areas it may take about three and a half to four and a half hours. If you need it sooner, please leave a message for customer service after the order was placed, and we will do our best to help you." },
  date_closed: { group: "Date & quantity", label: "Chosen date is a closed day (no offer: the day before or after is closed too)", text: "Sorry, we are closed on {date} for {reason}. Let us pick another date.", vars: ["date", "reason"] },
  // Abraham, Nov 20, 2026: a closed day with the day before and the day after both open (then the date prompt and back line)
  // Box 17, closed day (Abraham, Nov 22, 2026): played as recorded pieces with the live parts between them
  closed_day_intro: { group: "Date & quantity", label: "Box 17: We are closed on {date} for {reason}", text: "We are closed on {date} for {reason}.", vars: ["date", "reason"] },
  closed_day_get: { group: "Date & quantity", label: "Box 17: get it the day before", text: "You can get it the day before, on {before}, and keep it until {after}, at 9:00 AM, for a total of {price}.", vars: ["before", "after", "price"] },
  closed_book_it: { group: "Date & quantity", label: "Box 17: To book it, press 1", text: "To book it, press 1." },
  closed_pick_another: { group: "Date & quantity", label: "Box 17: To pick another date, press 2", text: "To pick another date, press 2." },
  // Box 18, confirm the date (Abraham, Nov 22, 2026): recorded pieces; off the line until the second-day rules are in
  box18_book: { group: "Date & quantity", label: "Box 18: To book the {item} for {date} press 1", text: "To book the {item} for {date}, press 1.", vars: ["item", "date"] },
  box18_second: { group: "Date & quantity", label: "Box 18: To add it also for {weekday} for only {price} more, press 2", text: "To add it also for {weekday}, for only {price} more, press 2.", vars: ["weekday", "price"] },
  // Thursday to Sunday on the phone (Abraham, Dec 1, 2026, open question A31 / #16: yes, never in Chanukah weeks, the
  // same rule as the website and offers). Words wait for his OK: the step plays on preview only until both are approved
  box18_thusun: { group: "Date & quantity", pending: true, label: "Box 18 on a Thursday: keep it Thursday to Sunday (picked up Monday), press 4", text: "To keep it from Thursday to Sunday, picked up on Monday, for {price}, press 4.", vars: ["price"] },
  // P21 (Abraham, Dec 3, 2026, 10:59 PM ET, exact words): after Box 18 key 4 (Admin "thuSunWeekendWords"); the price and
  // date are spoken live (Puck), each fixed part is a slot (ws_a, ws_b, ws_c)
  thusun_weekend: { group: "Date & quantity", label: "Thursday to Sunday chosen: the weekend special line (approved Dec 3, 2026)", text: "Good news! Our weekend special was applied for you! You will be charged for only one and a half days, a total of {price}. Your rental will be picked up on {date}. Please make sure it is ready outside on time.", vars: ["price", "date"] },
  ws_a: { group: "Date & quantity", label: "Weekend special, slot ws_a", text: "Good news! Our weekend special was applied for you! You will be charged for only one and a half days, a total of" },
  ws_b: { group: "Date & quantity", label: "Weekend special, slot ws_b", text: "Your rental will be picked up on" },
  ws_c: { group: "Date & quantity", label: "Weekend special, slot ws_c", text: "Please make sure it is ready outside on time." },
  thusun_price: { group: "Date & quantity", pending: true, label: "Thursday to Sunday chosen: the price and the Monday pickup", text: "For Thursday to Sunday, you will be charged for only one and a half days, a total of {price}. Your rental will be picked up on {date}. Please make sure it is ready outside on time.", vars: ["price", "date"] },
  box18_other_date: { group: "Date & quantity", label: "Box 18: To choose a different date, press 3", text: "To choose a different date, press 3." },
  address_outside_area: { group: "Checkout", label: "Address outside the delivery area", text: "Sorry, we only deliver in Kiryas Joel and nearby Orange County towns. Please say a delivery address in our area." },
  address_not_found: { group: "Checkout", label: "Address not found on the map", text: "Sorry, we could not find that address. Please say the full address again: the house number, the street, and the town.", pending: true },
  // Box 56 (Abraham, Nov 24, 2026, 21:02, approved): order number, total, the breakdown by rental type, then the hold line
  checkout_order_number: { group: "Checkout", label: "Your order number is {number} (not played before payment: the order number is said only after the payment is approved, Abraham)", text: "Your order number is {number}.", vars: ["number"] },
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM, approved words): right before the total, only when a
  // discount was left out. The recording runs up to "will be"; the total is said with the money number clips.
  one_discount_free_sunday: { group: "Checkout", label: "One discount per order: the free 4th Sunday was applied (before the total)", text: "Your free fourth Sunday was applied. Only one discount can be used per order. Your order total will be {total}.", vars: ["total"] },
  one_discount_personal: { group: "Checkout", label: "One discount per order: the customer's discount was applied (before the total)", text: "Your discount was applied. Only one discount can be used per order. Your order total will be {total}.", vars: ["total"] },
  checkout_total: { group: "Checkout", label: "Box 56: Your total is {total}", text: "Your total is {total}.", vars: ["total"] },
  checkout_includes: { group: "Checkout", label: "Box 56: That includes {amount} {type} (once per rental type), {delivery} for delivery, and {tax} sales tax", text: "That includes {amount} {type}, {delivery} for delivery, and {tax} sales tax.", vars: ["amount", "type", "delivery", "tax"] },
  terms_notice: {
    group: "Checkout",
    label: "Terms notice (press #)",
    textOnly: true,
    text: "By pressing #, you agree to our Terms and Conditions. To review them, go to hupupattractions.com/terms. To get the link by text message, press 1. To continue, press #.",
  },
  // Deep check Dec 2 item 16: the voice reads "#" as "hash" or "number sign"; every other line says "pound". Draft for
  // Abraham: plays instead of the line above once he approves these exact words
  terms_notice_pound: {
    group: "Checkout",
    label: "Terms notice saying \"pound\" instead of \"#\" (draft for Abraham; replaces the Terms notice once approved)",
    textOnly: true,
    text: "By pressing pound, you agree to our Terms and Conditions. To review them, go to hupupattractions.com/terms. To get the link by text message, press 1. To continue, press pound.",
    pending: true,
  },
  // Terms step, press 1 (Abraham, Dec 3, 2026, approved): after the link went out by text or email; pound accepts the
  // Terms and the booking goes on. Hark uploads the Puck recording to this slot.
  terms_link_sent: { group: "Checkout", label: "Terms link sent (text or email); pound accepts and continues", text: "Thank you. A link to our Terms and Conditions has been sent to you. Please review it at your convenience. By pressing pound, you agree to our Terms and Conditions. To continue with your booking, press pound." },
  // Abraham, Dec 3, 2026 (approved): the Terms line with "email or text message"; stays off (Admin
  // "termsLineEmailOrText") until the final Terms are in
  terms_notice_v3: { group: "Checkout", label: "Terms notice: email or text message (approved; Admin switch, off until the final Terms are in)", text: "By pressing pound, you agree to our Terms and Conditions. They are available at hup up attractions dot com slash terms. To get the link by email or text message, press 1. To continue, press pound." },
  terms_link_no_text: { group: "Checkout", label: "Can't text the Terms link (no text consent)", text: "We cannot text you, because you did not agree to text messages, but you can read our Terms at hupupattractions.com/terms." },
  terms_required: { group: "Checkout", label: "Terms not accepted", text: "To finish your booking, you need to accept our Terms and Conditions. Please call us back anytime. Goodbye!" },
  link_emailed: { group: "Checkout", label: "Payment link emailed (caller said no to texts; Abraham, Nov 13, 2026)", text: "No problem, we will not text you. We just emailed you a secure payment link. Your party rentals are saved for {minutes} minutes while you pay. After that, they go back into stock, and you will need to book them again.", vars: ["minutes"] },
  link_emailed_consented: {
    group: "Checkout",
    label: "Payment link emailed (caller agreed to texts, texting not live yet). Approved by Abraham, Nov 12, 2026",
    text: "We just emailed you a secure payment link. Your party rentals are saved for {minutes} minutes while you pay. After that, they go back into stock, and you will need to book them again.",
    vars: ["minutes"],
  },
  // Pay by keypad through Stripe (Abraham, Nov 12, 2026). Wording approved Nov 13, 2026; still owner test only.
  // Sola PhonePay (Abraham, Nov 14, 2026): drafts until he approves them; they play only on his own test calls until then
  phonepay_choice: { group: "Pay by card (Sola PhonePay)", label: "Pay now or get a link", text: "Press 1 to pay now by card. Press 2 to get a secure payment link instead." }, // approved Nov 14
  // Abraham approved the wording (Nov 14, 2026). No recording is made until he picks the voice and approves the audio;
  // until then the lines play in the live voice and PhonePay stays on his own test calls only.
  // Abraham, Nov 17, 2026: card on the call stays the default; this offers a link by text instead. Approved with "press 0".
  phonepay_link_option: { group: "Pay by card (Sola PhonePay)", label: "Before the card: get a payment link by text instead", text: "To pay by card now, please stay on the line. To get a secure payment link by text instead, press 0." },
  // Payment flow on the phone (Abraham, Nov 17, 2026, sheet boxes 140 to 146): approved word for word
  pay_card_line: { group: "Pay by card (Sola PhonePay)", label: "Box 140: card line (no key: the hold line, then the payment line; 0: a payment link)", text: "If you would like to pay by credit or debit card, please stay on the line. To receive a payment link instead, press 0." }, // approved Nov 24, 2026
  // Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): the line before the payment link in the last minutes before the Shabbos cut-off;
  // his exact words are coming (Hark sends them): not played until approved in Admin
  card_cutoff_soon: { group: "Pay by card (Sola PhonePay)", label: "Card payment too close to the Shabbos or Yom Tov cut-off (before the payment link), NOT APPROVED yet: Abraham's words are coming", text: "Card payments by phone are closed now before {reason}. We will send you the payment link instead.", vars: ["reason"], pending: true }, // deep check Dec 2 item 14: draft, {reason} = "Shabbes" or "Yom Tov"
  // Books request B-20, phone (Dec 3, 2026): with "Phone Card Payment Takes the Deposit" on and deposits on, the phone
  // charges only the deposit. Draft words: never played, and the phone charges the whole amount as today, until approved
  pay_deposit_line: { group: "Pay by card (Sola PhonePay)", label: "Deposit line before the card payment (the deposit charged now, the balance and its due day), a draft waiting for Abraham's approval", text: "To confirm your booking, we will charge a deposit of {deposit} now. The remaining balance of {balance} is due by {date}.", vars: ["deposit", "balance", "date"], pending: true },
  pay_link_how: { group: "Pay by card (Sola PhonePay)", label: "Box 141: payment link by text or email", text: "To receive the payment link by text, press 1. To receive by email, press 2." },
  paylink_staff_call: { group: "Pay by card (Sola PhonePay)", pending: true, label: "Staff confirm before a payment link (new plan WF p.1; draft, waiting for Abraham)", text: "Thank you. Your order is reserved for now. A member of our team will call you back shortly to confirm the details and help you finish your order." },
  pay_link_sent: { group: "Pay by card (Sola PhonePay)", label: "Box 146: payment link sent", text: "Done! We just sent you your payment link. Please complete your payment to keep your booking reserved within the next ten minutes. Otherwise, the booking will be released. Thank you for calling Hup Up Attractions!" } /* Abraham's exact words, Nov 30, 2026, 10:25 PM ET (approved); the whole recording at hold minutes 10 */,
  // Box 56's last line (Abraham, Nov 25, 2026, approved): one recording, right before the secure payment line
  pay_hold_secure: { group: "Pay by card (Sola PhonePay)", label: "Box 56: connecting to the secure payment line", text: "We will now connect you to our secure payment line. All card information is processed securely and directly by our provider, to ensure your card details remain private and protected. This may take a few moments. Please stay on the line while we connect you. Once your payment has been processed, please remain on the line to receive your booking confirmation." },
  phonepay_back: { group: "Pay by card (Sola PhonePay)", label: "Back from the payment line", text: "Thank you. Let us finish your order." }, // approved Nov 14 ("Let's", spelled out by the standing rule)
  phonepay_paid: { group: "Pay by card (Sola PhonePay)", label: "Payment found", text: "Your payment was received. You are all set!" }, // approved Nov 14 ("You're", spelled out)
  // P4 (Abraham, Dec 3, 2026, exact words, approved): after the payment-failed line, before the shared goodbye pieces;
  // Hark uploads the recording to this slot
  pay_try_again_later: { group: "Pay by card (Sola PhonePay)", label: "After the payment-failed line: please try again later", text: "Please try again later." },
  phonepay_not_found: { group: "Pay by card (Sola PhonePay)", label: "Payment not found", text: "We could not confirm your payment yet. We will send you a secure payment link, and our team will call you back if needed." }, // approved Nov 14 (spelled out)
  phonepay_third_decline: { group: "Pay by card (Sola PhonePay)", label: "Third decline on a call (not active yet)", text: "Not active yet: Abraham will send this line.", pending: true }, // Nov 18, 2026: wording to come; the approved "card did not go through" line plays until then
  phonepay_blocked: { group: "Pay by card (Sola PhonePay)", label: "Card payment blocked for this number (not active yet)", text: "Not active yet: Abraham will send this line.", pending: true }, // Nov 18, 2026: wording to come; the caller gets the payment link until then
  // Box 148 (Abraham, Nov 25, 2026, 00:29): no name; four recordings around the order number (one digit at a time)
  phonepay_approved: { group: "Pay by card (Sola PhonePay)", label: "After payment, Line 1: payment approved and the order number (the order number is spoken only here, after the payment is approved)", text: "Thank you! Your payment was approved, and your booking is confirmed. Your order number is {number}.", vars: ["number"] },
  // Abraham dictated Nov 25, 2026, 4:43 PM; held until he approves the exact words (5:50 PM): not played yet
  pay_approved_dates: { group: "Pay by card (Sola PhonePay)", label: "After payment, Line 2: delivery and pickup dates (piece 1 is Line 2a, piece 2 is Line 2b; the dates are spoken by the system)", text: "We will deliver on {date} and pick up on {pickup}.", vars: ["date", "pickup"] },
  // Abraham, Nov 26, 2026, 01:28 ET (approved): right after the dates line, only when it plays
  pay_approved_pickup_note: { group: "Pay by card (Sola PhonePay)", label: "After payment, Line 3: rental ready outside by 9 AM for pickup", text: "Please make sure your rental is ready outside for pickup by 9 AM, to ensure an on-time pickup." },
  phonepay_approved_star: { group: "Pay by card (Sola PhonePay)", label: "After payment, line 3: star replays lines 1 and 2 (about 3 seconds for a key)", text: "To hear it again, press star." },
  // Hark for Abraham, Nov 26, 2026, 3:56 PM ET (exact words, recordings already made): line 5 and its sub-menu
  pay_confirm_offer: { group: "Pay by card (Sola PhonePay)", label: "After payment, line 5: confirmation and receipt by text or email (no wait: key 1 works while it plays, else straight on)", text: "To get your confirmation and receipt by text or email, press 1." },
  pay_confirm_how: { group: "Pay by card (Sola PhonePay)", label: "After payment, line 5 sub-menu: 1 text, 2 email, 3 both (then the number or email steps)", text: "For text, press 1. For email, press 2. For both, press 3." },
  pay_texted_receipt: { group: "Pay by card (Sola PhonePay)", label: "After payment, line 5 for callers signed up for text updates (no wait: key 1 = the receipt by email)", text: "We have texted you your order confirmation. To get your receipt by email, press 1." },
  // Hotline A item 58 (Dec 2026): the receipt by email (box 35) and the confirmation text (box 148) ended with no word of
  // whether they went out. Four lines, waiting for Abraham's OK (nothing is said there on the live line until then)
  receipt_emailed: { group: "Pay by card (Sola PhonePay)", pending: true, label: "After payment: the receipt was emailed (waits for Abraham's OK)", text: "We have emailed you your receipt." },
  receipt_email_failed: { group: "Pay by card (Sola PhonePay)", pending: true, label: "After payment: the receipt could not be emailed (waits for Abraham's OK)", text: "We could not email your receipt. Someone from our team will send it to you." },
  confirmation_texted: { group: "Pay by card (Sola PhonePay)", pending: true, label: "After payment: the confirmation was texted to the number entered (waits for Abraham's OK)", text: "We have texted you your order confirmation." },
  confirmation_text_failed: { group: "Pay by card (Sola PhonePay)", pending: true, label: "After payment: the confirmation could not be texted (waits for Abraham's OK)", text: "We could not text your order confirmation. Someone from our team will send it to you." },
  phonepay_approved_text: { group: "Pay by card (Sola PhonePay)", label: "After payment, Line 5a: confirmation by text (callers signed up for order texts; 1 = a different number)", text: "We will text your confirmation to the number you are calling from. To send it to a different number, press 1." },
  phonepay_approved_bye: { group: "Pay by card (Sola PhonePay)", label: "Old after-payment closing (removed Nov 26, 2026; no longer played)", text: "We look forward to serving you again. Thank you for choosing Hup Up Attractions!" },
  // Abraham, Nov 25, 2026, 12:22 (approved): box 148 for callers not signed up for order texts, in place of part B2
  pay_approved_optin: { group: "Pay by card (Sola PhonePay)", label: "After payment, Line 5b: order texts sign-up (callers not signed up for order texts; 1 = sign up the calling number)", text: "To receive your confirmation and order updates by text, press 1." },
  phonepay_approved_join: { group: "Pay by card (Sola PhonePay)", label: "Box 148: confirmation and order updates by text (callers who did not agree to texts; draft)", text: "To receive your confirmation and order updates by text, press 1.", pending: true },
  phonepay_unclear: { group: "Pay by card (Sola PhonePay)", label: "Box 147: payment could not be confirmed", text: "Sorry, we could not confirm your payment. To try again, press 1." }, // approved Nov 18, 2026 (box 147)
  phonepay_retry: { group: "Pay by card (Sola PhonePay)", label: "Card did not go through (tries 1 to 4)", text: "We are sorry, your card did not go through. To try again, press 1." }, // approved Nov 15
  phonepay_retry_last: { group: "Pay by card (Sola PhonePay)", label: "Card did not go through (try 5, last chance)", text: "We are sorry, your card did not go through. You have one more chance. To try again, press 1." }, // approved Nov 15
  phonepay_failed: { group: "Pay by card (Sola PhonePay)", label: "Card did not go through (try 6, call ends)", text: "We are sorry, we were not able to process your card at this time. Please call us back later to complete your order, or you can contact customer service at extension 3 from the main menu. Thank you for calling Hup Up Attractions. Goodbye." }, // approved Nov 15
  pay_start: { group: "Pay by keypad", label: "Before the card steps", text: "Let us take care of your payment now. Please have your card ready." },
  pay_card_number: { group: "Pay by keypad", label: "Card number", text: "Please enter your card number on your keypad. When you are finished, please press pound." },
  pay_expiration: { group: "Pay by keypad", label: "Expiration date", text: "Please enter the expiration date, two digits for the month and two digits for the year. When you are finished, please press pound." },
  pay_security_code: { group: "Pay by keypad", label: "Security code", text: "Please enter the security code on your card. When you are finished, please press pound." },
  pay_postal_code: { group: "Pay by keypad", label: "Billing ZIP code", text: "Please enter the billing ZIP code for your card. When you are finished, please press pound." },
  pay_processing: { group: "Pay by keypad", label: "While the payment goes through", text: "One moment while we process your payment." },
  pay_success: { group: "Pay by keypad", label: "Payment approved (Abraham)", text: "Payment received, thank you!" },
  pay_declined: { group: "Pay by keypad", label: "Card declined: try again or link", text: "Sorry, that card did not go through. To try again, press 1. To get a secure payment link by email instead, press 2." },
  link_call_back: { group: "Checkout", label: "No texts and no email", text: "No problem, we will not text you. Someone from our team will call you shortly to finish your payment." },

  // Talk to a person
  transfer_connecting: { group: "Talk to a person", label: "Connecting", text: "One moment, please. We are connecting you to our team." }, // the live words (Abraham, Nov 27, 2026)
  // Abraham, Nov 27, 2026, 1:20 AM: customer service transfers only (main menu key 3, bookings menu key 0)
  transfer_connecting_cs: { group: "Talk to a person", label: "Connecting to customer service", text: "One moment, please. We are connecting you to our customer service." },
  // Abraham's own wording (same line for both), followed straight by the voicemail beep
  transfer_failed: { group: "Talk to a person", label: "No one answered (then voicemail)", text: "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!" },
  operator_unavailable: { group: "Talk to a person", label: "No one available (then voicemail)", text: "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!" },

  // Voicemail (Main box)
  menu_voicemail: { group: "Voicemail", label: "Menu option when the office is closed: leave a message", text: "To leave us a message, press 0." },
  voicemail_offer: { group: "Voicemail", label: "Offer after no one answered", text: "To leave a message, press 1. To keep booking, press star." },
  // Abraham, Nov 11, 2026, approved word for word, every voicemail box (main and each extension).
  vm_greeting: {
    group: "Voicemail",
    label: "Greeting while the office is open (every box except key 9)",
    text: "We apologize that we are unable to answer your call. Our team is assisting other customers right now. Please feel free to leave a message after the tone and we will get back to you as soon as possible. When you are finished, you may hang up or press the pound key.",
  },
  // Staff voicemail access by phone (Abraham, Nov 13, 2026): drafts, hidden (7 then 4 during a greeting), preview only.
  // Full voicemail by phone (Abraham, Nov 23, 2026): wording approved for the computer voice; Hark records after his y
  vm_box_number: { group: "Voicemail", label: "Full voicemail: enter the box number", text: "Please enter your box number, then press pound." },
  vm_password: { group: "Voicemail", label: "Full voicemail: enter the password", text: "Please enter your password, then press pound." },
  vm_password_wrong: { group: "Voicemail", label: "Full voicemail: wrong password", text: "That password is not correct. Please try again." },
  vm_counts: { group: "Voicemail", label: "Full voicemail: new and saved messages", text: "You have {new} new messages and {saved} saved messages.", vars: ["new", "saved"] },
  vm_main: { group: "Voicemail", label: "Full voicemail: main menu", text: "For new messages, press 1. To send a message, press 2. For saved messages, press 3. For greetings, press 4. For personal options, press 5. For deleted messages, press 6. To exit, press star." },
  vm_shared_key: { group: "Voicemail", label: "Full voicemail: the shared boxes (new line, waiting for Abraham's y)", text: "For the shared voicemail boxes, press 8." },
  vm_shared_menu: { group: "Voicemail", label: "Full voicemail: a shared box (new line, waiting for Abraham's y)", text: "For new messages, press 1. For saved messages, press 3. For deleted messages, press 6." },
  vm_goodbye: { group: "Voicemail", label: "Full voicemail: goodbye", text: "Goodbye." },
  vm_header: { group: "Voicemail", label: "Full voicemail: before each message", text: "Message received {date}, at {time}, from {from}.", vars: ["date", "time", "from"] },
  vm_during: { group: "Voicemail", label: "Full voicemail: keys during a message (once, as the first message starts)", text: "During a message: to go back 5 seconds, press 1. To pause, press 2. To go forward 5 seconds, press 3. To hear the date and number again, press 5. To erase, press 7. To save, press 9. To skip to the end, press pound." },
  vm_paused: { group: "Voicemail", label: "Full voicemail: paused", text: "Paused. To continue, press 2." },
  vm_after: { group: "Voicemail", label: "Full voicemail: after a message", text: "To replay, press 4. For the date and number, press 5. To forward, press 6. To erase, press 7. To reply, press 8. To save, press 9. To keep it as new, press pound." },
  vm_msg_saved: { group: "Voicemail", label: "Full voicemail: message saved", text: "Message saved." },
  vm_msg_erased: { group: "Voicemail", label: "Full voicemail: message erased", text: "Message erased." },
  vm_msg_kept: { group: "Voicemail", label: "Full voicemail: kept as new", text: "Message kept as new." },
  vm_no_more: { group: "Voicemail", label: "Full voicemail: no more messages", text: "You have no more messages." },
  vm_fwd_menu: { group: "Voicemail", label: "Full voicemail: forward", text: "To forward to another voicemail box, press 1. To forward by email, press 2." },
  vm_for_key: { group: "Voicemail", label: "Full voicemail: one box or person in a list", text: "For {name}, press {key}.", vars: ["name", "key"] },
  vm_note_offer: { group: "Voicemail", label: "Full voicemail: forward, add a note", text: "To add a recorded note before the message, press 1. Otherwise, stay on the line." },
  vm_note_record: { group: "Voicemail", label: "Full voicemail: record the note", text: "Please record your note after the tone. When you are finished, press pound." },
  vm_forwarded: { group: "Voicemail", label: "Full voicemail: forwarded", text: "Message forwarded." },
  vm_reply_menu: { group: "Voicemail", label: "Full voicemail: reply", text: "To reply with a voice message, press 1. To call the caller back, press 2." },
  vm_callback_off: { group: "Voicemail", label: "Full voicemail: call back not available", text: "Calling back is not available yet." },
  vm_reply_none: { group: "Voicemail", label: "Full voicemail: no voice reply for an outside caller", text: "This message did not come from a voicemail box, so a voice reply is not available." },
  vm_choose_box: { group: "Voicemail", label: "Full voicemail: send, choose a box", text: "Please choose a box." },
  vm_record_msg: { group: "Voicemail", label: "Full voicemail: record a message", text: "Please record your message after the tone. When you are finished, press pound." },
  vm_send_review: { group: "Voicemail", label: "Full voicemail: send review", text: "To send it, press 1. To listen to it, press 2. To record it again, press 3." },
  vm_msg_sent: { group: "Voicemail", label: "Full voicemail: sent", text: "Message sent." },
  vm_canceled: { group: "Voicemail", label: "Full voicemail: canceled", text: "Message canceled." },
  vm_deleted_count: { group: "Voicemail", label: "Full voicemail: deleted messages", text: "You have {count} deleted messages. They are kept for 30 days.", vars: ["count"] },
  vm_deleted_count_days: { group: "Voicemail", label: "Full voicemail: deleted messages, with the days set in Admin (draft for Abraham; plays only when the days are not 30)", text: "You have {count} deleted messages. They are kept for {days} days.", vars: ["count", "days"], pending: true }, // deep check Dec 2 item 20
  vm_deleted_after: { group: "Voicemail", label: "Full voicemail: after a deleted message", text: "To restore this message to saved messages, press 9. To erase it forever, press 7. For the next message, press pound." },
  vm_erase_confirm: { group: "Voicemail", label: "Full voicemail: erase forever, confirm", text: "To erase this message forever, press 7 again." },
  vm_restored: { group: "Voicemail", label: "Full voicemail: restored", text: "Message restored." },
  vm_erased_forever: { group: "Voicemail", label: "Full voicemail: erased forever", text: "Message erased forever." },
  vm_greet_menu: { group: "Voicemail", label: "Full voicemail: greetings", text: "To listen to your greeting, press 1. To record a personal greeting, press 2. To use the standard greeting, press 3." },
  vm_greet_record: { group: "Voicemail", label: "Full voicemail: record a greeting", text: "Please record your greeting after the tone. When you are finished, press pound." },
  vm_review: { group: "Voicemail", label: "Full voicemail: greeting and name review", text: "To keep it, press 1. To listen to it, press 2. To record it again, press 3." },
  vm_greet_saved: { group: "Voicemail", label: "Full voicemail: greeting saved", text: "Your greeting is saved." },
  vm_greet_standard: { group: "Voicemail", label: "Full voicemail: standard greeting chosen", text: "You are now using the standard greeting." },
  vm_no_greeting: { group: "Voicemail", label: "Full voicemail: no personal greeting yet (new line, waiting for Abraham's y)", text: "You do not have a personal greeting." },
  vm_personal: { group: "Voicemail", label: "Full voicemail: personal options", text: "To change your password, press 1. To record your name, press 2. To turn new message alerts on or off, press 3." },
  vm_newpin: { group: "Voicemail", label: "Full voicemail: new password", text: "Please enter a new password of 4 to 8 digits, then press pound." },
  vm_newpin_again: { group: "Voicemail", label: "Full voicemail: new password again", text: "Please enter the same password again, then press pound." },
  vm_newpin_nomatch: { group: "Voicemail", label: "Full voicemail: passwords did not match", text: "The passwords did not match. Please try again." },
  vm_newpin_saved: { group: "Voicemail", label: "Full voicemail: password changed", text: "Your password is changed." },
  vm_name_record: { group: "Voicemail", label: "Full voicemail: record your name", text: "Please say your name after the tone, then press pound." },
  vm_name_saved: { group: "Voicemail", label: "Full voicemail: name saved (new line, waiting for Abraham's y)", text: "Your name is saved." },
  vm_alerts_on: { group: "Voicemail", label: "Full voicemail: alerts on", text: "New message alerts are now on." },
  vm_alerts_off: { group: "Voicemail", label: "Full voicemail: alerts off", text: "New message alerts are now off." },
  vm_not_valid: { group: "Voicemail", label: "Full voicemail: wrong key", text: "Sorry, that is not a valid selection. Please try again." },
  vma_pin: { group: "Voicemail", label: "Staff access: ask for the password (Abraham, word for word)", text: "Please enter your password." },
  vma_wrong: { group: "Voicemail", label: "Staff access: wrong password", text: "Sorry, that password is not right. Please try again." },
  vma_locked: { group: "Voicemail", label: "Staff access: locked", text: "Voicemail access is locked for now. Please try again later. Goodbye." },
  vma_box: { group: "Voicemail", label: "Staff access: choose a box or call out", text: "Please enter the number of the voicemail box. For the main box, press 1. To call a customer, press 0. To charge a custom amount, press 7. To change your password, press star." },
  vma_out_enter: { group: "Voicemail", label: "Staff access: call out, enter the number (Abraham, word for word)", text: "Please enter the phone number." },
  vma_out_bad: { group: "Voicemail", label: "Staff access: call out, not a valid number (Abraham)", text: "It is not a valid phone number. Please try again." },
  // Owner custom charge (Abraham, Nov 14, 2026): owner voicemail menu, key 7; wording approved (no recording until he picks the voice)
  vma_charge_amount: { group: "Voicemail", label: "Owner custom charge: enter the amount", text: "Enter the amount in dollars and cents. For example, for 125 dollars, press 1 2 5 0 0. When you are finished, please press pound." }, // approved Nov 14
  vma_charge_readback: { group: "Voicemail", label: "Owner custom charge: read the amount back", text: "You entered {dollars} dollars and {cents} cents. Press 1 to confirm, or 2 to enter it again.", vars: ["dollars", "cents"] }, // approved Nov 14
  vma_charge_note: { group: "Voicemail", label: "Owner custom charge: optional order number", text: "To add an order number, enter it now. When you are finished, please press pound. To skip, just press pound." }, // approved Nov 14
  vma_charge_bad: { group: "Voicemail", label: "Owner custom charge: amount not allowed", text: "That amount is not allowed. Please try again." }, // approved Nov 14
  vma_charge_back: { group: "Voicemail", label: "Owner custom charge: back in the menu", text: "You are back in the owner menu." }, // approved Nov 14
  vma_count: { group: "Voicemail", label: "Staff access: how many messages", text: "You have {count} messages, newest first.", vars: ["count"] },
  vma_none: { group: "Voicemail", label: "Staff access: empty box", text: "There are no messages in this box." },
  vma_message: { group: "Voicemail", label: "Staff access: before each message", text: "Message {n}, from {number}, on {date} at {time}.", vars: ["n", "number", "date", "time"] },
  vma_options: { group: "Voicemail", label: "Staff access: after each message", text: "To replay this message, press 1. For the next message, press 2. To mark it as heard, press 3. To call this person back, press 4. To choose another box, press star." },
  vma_heard: { group: "Voicemail", label: "Staff access: marked as heard", text: "Marked as heard." },
  vma_end: { group: "Voicemail", label: "Staff access: no more messages", text: "That was the last message. To choose another box, press star, or hang up." },
  vma_calling: { group: "Voicemail", label: "Staff access: calling back", text: "Calling them back now." },
  vma_newpin: { group: "Voicemail", label: "Staff access: change the password, step 1", text: "Please enter your new password, 4 to 8 digits. When you are finished, please press pound." },
  vma_newpin_again: { group: "Voicemail", label: "Staff access: change the password, step 2", text: "Please enter the new password again. When you are finished, please press pound." },
  vma_newpin_saved: { group: "Voicemail", label: "Staff access: password changed", text: "Your password was changed." },
  vma_newpin_bad: { group: "Voicemail", label: "Staff access: new password not accepted", text: "The passwords did not match, or it was not 4 to 8 digits. Please try again." },
  vma_no_number: { group: "Voicemail", label: "Staff access: no number to call", text: "Sorry, there is no number we can call back for this message." },
  // Key 9 (Abraham, Nov 11, 2026, word for word): feedback and comments only.
  // Key 8 catalog (Abraham, Phone Menu v3), approved word for word.
  catalog_menu: { group: "Catalog (key 8)", label: "Text or email", text: "To receive our catalog by text, press 1. To get it by email, press 2." },
  // Every phone flow that texts the caller (payment link, key 8 catalog, promo texts): boxes 142 to 144 (Abraham,
  // Nov 17, 2026), approved word for word. They replace the old key 8 lines. The caller's number is never read out.
  text_which: { group: "Texts to the caller (every flow)", label: "Box 142: which number", text: "To text it to the number you are calling from, press 1. To enter a different number, press 2." },
  text_enter: { group: "Texts to the caller (every flow)", label: "Box 143: enter a different number", text: "Please enter the 10-digit phone number. When you are finished, please press pound." },
  text_heard: { group: "Texts to the caller (every flow)", label: "Box 144: read the number back", text: "I have {number}. If that is correct, press 1. To enter a different number, press 2.", vars: ["number"] },
  catalog_text_which: { group: "Catalog (key 8)", label: "Text: which number", text: "We will text it to the number you are calling from. To use this number, press 1. To enter a different number, press 2." },
  catalog_text_enter: { group: "Catalog (key 8)", label: "Text: enter a number", text: "Please enter the 10-digit phone number, then press pound." },
  catalog_text_heard: { group: "Catalog (key 8)", label: "Text: read the number back", text: "I have {number}.", vars: ["number"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  catalog_texted: { group: "Catalog (key 8)", label: "Text: done, piece 1 (then the shared star line and goodbye)", text: "We have just sent our catalog to your phone by text message! Please take a look to explore a wide variety of attractions and endless fun for your entire family." }, // Abraham, Nov 30, 2026, 12:29 AM ET (approved)
  catalog_text_not_yet: { group: "Catalog (key 8)", label: "Text: the text could not be sent (email instead)", text: "Sorry, we cannot send it by text just yet. Let us send it by email instead." },
  // Hotline A item 56 (Dec 2026): the catalog email could not be sent; back to the key 8 menu (went_wrong says "the main
  // menu"). Waits for Abraham's OK; until then the live line plays went_wrong and really goes to the main menu
  // Abraham, Dec 3, 2026, 10:39 PM ET (his exact words): key 1 starts the catalog email steps over, key 2 the main menu
  catalog_email_failed: { group: "Catalog (key 8)", label: "Email: the catalog email could not be sent (1 try again, 2 main menu)", text: "Sorry, we could not send you the catalog right now. To try again, press 1. To go back to the main menu, press 2." },
  catalog_email_info: { group: "Catalog (key 8)", label: "Email: send us an empty email (plays once the info@ auto-reply is on)", text: "You can also send us an empty email to info at hup up attractions dot com, with the subject Catalog, and we will send it right back to you." },
  catalog_email_local: { group: "Catalog (key 8)", label: "Email step 1: the first part", text: "Please enter the first part of your email address, up to the at symbol. To say it, wait for the tone, then say it letter by letter. When you are finished, please press pound." },
  // Box 103 (Abraham, Nov 22, 2026; recorded by Hark, 10 percent faster): every time a caller types an email on the keypad
  catalog_keypad_help: { group: "Catalog (key 8)", label: "Email: keypad directions (when the caller starts typing; every email typed on the keypad, in every flow)", text: "Press a key once for the first letter, twice for the second letter, and three times for the third letter. Example, to type letter C, press 2 three times. To type a number, press it one more time after the last letter. Example, to type number 7, press 7 five times. For 0, press 0 once. For number 1, press 1 once. For a dot, press 1 twice. For a dash, press 1 three times. For an underscore, press 1 four times. If the next letter is on the same key, wait one second first. To go back one letter, press star one time. When you are done, press pound, or you can hang up." },
  // Address typing (Abraham, Nov 22, 2026): the box 103 how-to, the space line, then the pound line
  address_keypad_help: { group: "Checkout", label: "Address: keypad directions", text: "Press a key once for the first letter, twice for the second letter, and three times for the third letter. Example, to type letter C, press 2 three times. To type a number, press it one more time after the last letter. Example, to type number 7, press 7 five times. For 0, press 0 once. For number 1, press 1 once. For a dot, press 1 twice. For a dash, press 1 three times. For an underscore, press 1 four times. If the next letter is on the same key, wait one second first. To go back one letter, press star one time. To add a space between words, press star twice. When you are done, press pound, or you can hang up." },
  catalog_got: { group: "Catalog (key 8)", label: "Email: read back what we got", text: "We got {letters}. To continue, press pound. To start over, press 1. To add more, press 2.", vars: ["letters"] },
  catalog_got_heard: { group: "Catalog (key 8)", pending: true, label: "Email: read back what we got, before the shared confirm ending (draft, waiting for Abraham)", text: "We got {letters}.", vars: ["letters"] },
  catalog_add_more_3: { group: "Catalog (key 8)", pending: true, label: "Email read-back: add more on key 3, after the shared confirm ending (draft, waiting for Abraham)", text: "To add more, press 3." },
  catalog_ending: { group: "Catalog (key 8)", label: "Email: choose the ending", text: "Now choose the ending. For at gmail dot com, press 1. For at outlook dot com, press 2. For at yahoo dot com, press 3. For at icloud dot com, press 4. For a different ending, press 5." },
  catalog_domain: { group: "Catalog (key 8)", label: "Email: a different ending", text: "Please give us the ending, after the at symbol. To say it, wait for the tone. When you are finished, please press pound." },
  catalog_final: { group: "Catalog (key 8)", label: "Email: final check", text: "Your email address is {email}.", vars: ["email"] }, // Nov 23, 2026: ends with the shared Confirm ending (no pound to continue)
  // Box 108a (Abraham, Nov 25, 2026, Batch 2): after the final check, before the catalog is sent
  box108a_ask: { group: "Catalog (key 8)", label: "Box 108a: save the email with the phone number", text: "To save this email address with your phone number, press 1. To skip, press pound." },
  box108a_saved: { group: "Catalog (key 8)", label: "Box 108a after key 1: saved", text: "Thank you. Your email address has been saved." },
  catalog_emailed: { group: "Catalog (key 8)", label: "Email: done, piece 1 (then the shared star line and goodbye)", text: "We have just emailed you our catalog! Please check your inbox to explore a wide variety of attractions and endless fun for your entire family. If you do not see it, kindly check your spam or junk folder." }, // Abraham, Nov 30, 2026, 12:29 AM ET (approved)
  catalog_back_to_menu: { group: "Catalog (key 8)", label: "Shared: after the catalog was emailed or texted, star for the main menu", text: "To go back to the main menu, press star." }, // Abraham, Nov 30, 2026, 12:29 AM ET (approved)
  catalog_main_star: { group: "Catalog (key 8)", label: "Email: done, star for the main menu", text: "To go to the main menu, press star." },
  catalog_bye: { group: "Catalog (key 8)", label: "Email: done, goodbye", text: "Thank you for calling Hup Up Attractions! Bye for now!" },
  vm9_greeting: {
    group: "Voicemail",
    label: "Key 9 greeting (general voicemail: feedback and comments)",
    text: "Thank you for your time. We want to hear from you, your feedback helps us improve our service. Please share your comments after the tone. If you would like a callback, please say your name and phone number. When you are finished, you may hang up or press the pound key.",
  },
  vm9_sent: { group: "Voicemail", label: "Key 9 message sent (after pressing 1)", text: "Thank you for your feedback! We truly appreciate it. Goodbye!" },
  vm_options: {
    group: "Voicemail",
    label: "Options after the caller presses #",
    text: "Thank you!\nTo send your message, press 1.\nTo listen to it, press 2.\nTo delete and re-record, press 3.",
  },
  vm_after_hours: {
    group: "Voicemail",
    label: "After-hours greeting (approved by Abraham, Dec 3, 2026, 11:50 PM ET)",
    text: "Our office is closed right now. Please leave your name, phone number, and your message after the tone, and we will call you back as soon as we open. To see our rentals anytime, send an email to info at hup up attractions dot com, with the word catalog in the subject. Thank you for calling Hup Up Attractions.",
  },
  vm_rerecord: { group: "Voicemail", label: "Before the tone when re-recording (press 3)", text: "Please re-record your message. When you are finished, please press pound." },
  vm_none_retry: { group: "Voicemail", label: "Nothing was recorded (Abraham)", text: "We did not receive a message. To try again, press 3. Otherwise, you may hang up." },
  vm_closed: {
    group: "Voicemail",
    label: "Greeting when the office is closed (every box except key 9; same hours as the website and key 7)",
    text: "Thank you for calling Hup Up Attractions. Our office is closed right now. Please leave a message after the tone and we will get back to you as soon as possible. When you are finished, you may hang up or press the pound key.",
  },
  vm_sent: { group: "Voicemail", label: "Message sent (after pressing 1)", text: "Thank you! Your message has been sent. We will get back to you as soon as possible. Goodbye!" },
  voicemail_prompt: { group: "Voicemail", label: "Before the beep (no longer played; replaced by the Greeting)", text: "Please leave your name, phone number, and a short message after the beep. Press pound when you are done." },
  voicemail_thanks: { group: "Voicemail", label: "After the message (no longer played; replaced by Message sent)", text: "Thanks! We got your message and will call you back soon. Bye for now!" },
  voicemail_none: { group: "Voicemail", label: "Caller didn't leave a message", text: "We did not get a message. Please call back anytime. Bye for now!" },

  // Spoken answers typed up and read back (Abraham approved the wording Nov 13, 2026; not active until he approves
  // speech to text and its price)
  spoken_readback: {
    group: "Checkout",
    label: "Read back a spoken answer (speech to text, Google voice)",
    // Nov 23, 2026: the read-back, then the shared Confirm ending (1 confirms, 2 says it again)
    text: "We got {text}.",
    vars: ["text"],
  },

  // Staff announcement when a staff phone answers (Abraham). Each extension can still have its own in Phone settings.
  staff_whisper: { group: "Ringing staff", label: "Staff hear when they answer (extensions with a number)", text: "Call from Hup Up Attractions, extension {number}, {name}. Press 1 to accept, or press 2 to reject.", vars: ["number", "name"] },
  staff_whisper_caller: { group: "Ringing staff", pending: true, label: "Staff hear who is calling, before the extension (draft, waiting for Abraham)", text: "Caller {caller}.", vars: ["caller"] }, // PH-25 (b)
  staff_whisper_no_number: { group: "Ringing staff", label: "Staff hear when they answer (Schools and Corporate, no extension number)", text: "Call from Hup Up Attractions, {name} extension. Press 1 to accept, or press 2 to reject.", vars: ["name"] },

  // Texts and emails the phone system sends (Abraham, Nov 13, 2026: every word on this page)
  msg_catalog_text: { group: "Texts and emails", message: true, label: "Catalog by text (key 8 and Admin)", text: "Hup Up Attractions: Here is our {Catalog Name}! You can call us anytime to book with our automated system at (845) 777-7585 Ext. 1." }, // approved Nov 18, 2026; {Catalog Name} from Admin, Catalog email & text
  msg_catalog_email_subject: { group: "Texts and emails", message: true, label: "Catalog email: subject (key 8 and info@ Catalog)", text: "Hup Up Attractions catalog" },
  msg_catalog_email_top: { group: "Texts and emails", message: true, label: "Catalog email: before the list of rentals", text: "Thank you for your interest in Hup Up Attractions!\n\nHere is our catalog:" },
  msg_catalog_email_bottom: { group: "Texts and emails", message: true, label: "Catalog email: after the list of rentals", text: "See our rentals: hupupattractions.com/#rentals\nTo book, call (845) 777-7585." },
  msg_payment_link_subject: { group: "Texts and emails", message: true, label: "Payment link email: subject", text: "Hup Up Attractions order #{number}", vars: ["number"] },
  msg_payment_link: { group: "Texts and emails", message: true, label: "Payment link (text and email) after a phone order", text: "Hup Up Attractions order #{number}: {items}. Rentals ${rentals} + delivery ${delivery} + sales tax ${tax} = total ${total}. Pay securely within {minutes} minutes to confirm: {link}", vars: ["number", "items", "rentals", "delivery", "tax", "total", "minutes", "link"] },
  msg_receipt_subject: { group: "Texts and emails", message: true, label: "Receipt email after a phone payment: subject", text: "Hup Up Attractions receipt for order #{number}", vars: ["number"] },
  msg_receipt_body: { group: "Texts and emails", message: true, label: "Receipt email after a phone payment", text: "{greeting}\n\nThank you for your payment! Here is your receipt.\n\nOrder number: {number}\nPaid on: {paid_on}\nAmount: ${amount}\nCard: ending in {last4}\n\nYour rentals are booked. If you have any questions, call us at (845) 777-7585 or reply to this email.\n\nHup Up Attractions\nhupupattractions.com", vars: ["greeting", "number", "paid_on", "amount", "last4"] },
  msg_payment_received: { group: "Texts and emails", message: true, label: "Payment received (one rental day; text, and email for website payments)", text: "Hup Up Attractions: payment received for order #{number}. You are all set for {date}! We will deliver that day and pick up {pickup}.", vars: ["number", "date", "pickup"] },
  msg_payment_received_days: { group: "Texts and emails", message: true, label: "Payment received (several rental days)", text: "Hup Up Attractions: payment received for order #{number}. You are all set for {dates}! We will deliver and pick up on the days you chose.", vars: ["number", "dates"] },
  // The first text after a phone consent (Abraham, Nov 24, 2026): ends with the required disclosure and the terms link
  // Abraham, Nov 27, 2026 (02:19-02:46 ET): approved word for word and switched on
  msg_seasonal_join_confirm: { group: "Texts and emails", message: true, label: "Seasonal offers sign-up confirmation. Texted once, right away, when a number joins the seasonal offers (phone Line 8 press 1, a JOIN text reply, or the website sign-up box confirmed with YES), also on Shabbes because the customer asked for it. A number that already signed up never gets it a second time.", text: "Hup Up Attractions: You have joined our seasonal offers. You will never miss a deal, special, or new rentals, with up to 5 messages a year. Message and data rates may apply. Reply STOP to stop, or HELP for help." },
  // Abraham, Nov 27, 2026 (item 5): the ending of the first text a number ever gets from us (approved word for word)
  // Abraham, Nov 27, 2026 (item 4): approved word for word; {time} = Shabbes ends + the Offers page pickup minutes
  msg_pay_mutze_pickup: { group: "Texts and emails", message: true, label: "Pay page, payment link email and receipt: the pickup sentence for a rental picked up on Mutze Shabbos (Friday rentals on Chanukah and Chol Hamoed). Other rentals keep the 9:00 AM sentence.", text: "Please have the rental outside your door on Mutze Shabbes {time}.", vars: ["time"] },
  msg_first_text_stop_help: { group: "Texts and emails", message: true, label: "Ending of the very first text a number gets from us (catalog, order or payment link). Added once, never to later texts, and not when the text already says STOP and HELP.", text: "Reply STOP to stop, or HELP for help." },
  msg_first_text_footer: { group: "Texts and emails", message: true, label: "Added to the first text after texting consent", text: "Msg frequency varies. Msg and data rates may apply. Reply STOP to opt out, HELP for help. Terms: {link}", vars: ["link"] },
  msg_terms_link: { group: "Texts and emails", message: true, label: "Terms and Conditions link by text (during checkout)", text: "Hup Up Attractions Terms and Conditions: {link}", vars: ["link"] },
} satisfies Record<string, PromptDef>;

/** Old lines no longer played anywhere (kept so nothing is lost; shown as "Not used"). Hotline Deep Check A item 60
 *  (Dec 2026): second_laser was listed here but still plays (a laser set whose name gives no 6 or 4 size, after it is
 *  added), so Admin showed it as "Not used"; it is no longer listed. */
// Hark's audit items 12 and 14 (Nov 24, 2026): lines no step plays any more were still shown as Live
export const RETIRED_PROMPTS = new Set<string>(["catalog_main_star", "book_note", "book_corporate", "box153", "no_input", "idle_warning", "only_some_left", "day_choice", "addr_rb_again", "type_email_symbols", "email_unclear", "thanks_order", "consent_unclear", "attraction_menu_back", "menu_category", "menu_empty", "retry_spoken", "addr_readback", "resume_added", "instr_intro", "menu_cart", "menu_operator", "menu_speech", "menu_repeat", "category_intro", "back_to_menu", "book_intro", "date_prompt", "date_confirm_day", "sold_out", "sold_out_options_cart", "sold_out_options", "after_add", "cart_summary", "consent_marketing_sent", "consent_marketing_yes", "consent_marketing_no", "transfer_failed", "menu_voicemail", "voicemail_offer", "voicemail_prompt", "voicemail_thanks", "voicemail_none", "catalog_text_which", "catalog_text_enter", "catalog_text_heard", "phonepay_link_option", "phone_confirm", "phone_enter", "phone_bad", "ask_email", "ask_email_required", "email_skip", "link_sent", "link_emailed", "link_emailed_consented", "link_call_back", "promo_enter", "promo_heard", "cart_expired", "addr_unit_skip", "ask_directions", "directions_saved", "addr_price", "vma_charge_amount", "vma_charge_readback", "vma_charge_bad", "address_outside_area", "phonepay_approved_join", "phonepay_back", "ocean_balls", "cart_add_balls", "instr_laser", "automated_only", "nearest_date", "laser_second_set", "laser_third_set", "laser_packs", "whole_ocean_200", "whole_pay_approved_text", "whole_pay_approved_optin", "catalog_keypad_help", "address_keypad_help", "taken_size_down", "taken_size_up", "mutze_delivery_lead"]); // mutze_delivery_lead: the phone says saturday_mutze_notice instead (Abraham, Dec 1, 2026, 12:58 AM final); kept with its history

/** The extension (or part of the call) each group of lines belongs to, for the Admin filter. New groups fall into "Other". */
export const PROMPT_AREAS: Record<string, string> = {
  "Welcome & main menu": "Main menu",
  "Whole menus (one recording each)": "Whole menus (one recording each)",
  "Errors & retries": "Wrong key, hold and timeouts",
  "Booking by item (key 1)": "Key 1: Bookings",
  "Laser tag extra sets (key 9)": "Key 1: Bookings",
  Browsing: "Key 1: Bookings",
  "Date & quantity": "Key 1: Bookings",
  Cart: "Key 1: Bookings",
  Checkout: "Key 1: Bookings",
  "Text message consent": "Key 1: Bookings",
  "Promo texts by phone (keys only)": "Key 1: Bookings",
  "Pay by keypad": "Key 1: Bookings",
  "Pay by card (Sola PhonePay)": "Key 1: Bookings",
  "Key 2: Instructions": "Key 2: Instructions",
  "Key 6: Learn about our rentals": "Key 6: Learn about our rentals",
  "Talk to a person": "Keys 0, 3, 4, 5 and Schools: ringing staff",
  "Ringing staff": "Keys 0, 3, 4, 5 and Schools: ringing staff",
  "Catalog (key 8)": "Key 8: Catalog",
  "Texts to the caller (every flow)": "Texts to the caller (every flow)",
  Voicemail: "Voicemail (every box) and Key 9",
  "Texts and emails": "Texts and emails",
};
export const promptArea = (group: string) => PROMPT_AREAS[group] ?? "Other";

export type PromptKey = keyof typeof PROMPTS;
/**
 * Lines whose approved words changed after they were recorded (Abraham, Nov 30, 2026, 1:00 PM ET: "Saturday night"
 * becomes "Mutze Shabbes"): a recording uploaded before this time says the old words and is not played; the live voice
 * says the new words until a new recording is uploaded.
 */
export const RERECORD_FROM: Record<string, Date> = {
  // Key 8 endings, new words (Abraham, Nov 30, 2026, 12:29 AM ET): piece 1 only, the star line and goodbye follow.
  // Hark's 5:10 PM check found the old approved words saved in Admin still playing ("in two separate messages ... Bye
  // for now!"): wording and recordings saved before this time are the old words and are not used.
  catalog_texted: new Date("2026-11-30T05:29:00Z"),
  catalog_emailed: new Date("2026-11-30T05:29:00Z"),
  mutze_delivery_lead: new Date("2026-11-30T20:01:00Z"), // new words again, Abraham, Nov 30, 2026, 3:01 PM ET
  // "on Mutze Shabbes" (Abraham, Nov 30, 2026, 3:21 PM ET, approved, exact)
  shabbes_cutoff_saved: new Date("2026-11-30T20:21:00Z"),
  shabbes_cutoff_part1: new Date("2026-11-30T20:21:00Z"),
  // P22 (Abraham, Dec 3, 2026, 9:49 PM ET): "start pressing keys" taken out (only key 9 types there)
  catalog_email_local: new Date("2026-12-04T02:49:00Z"),
  catalog_domain: new Date("2026-12-04T02:49:00Z"),
};
/** When a line's (or a piece's: "key#1") words last changed in the code, or null (the piece follows its whole line). */
export function rerecordFrom(key: string): Date | null {
  return RERECORD_FROM[key] ?? RERECORD_FROM[key.split("#")[0]] ?? null;
}
export type PromptOverride = { /** the words its uploaded recording says (Nov 30, 2026: price lines) */ recordedWords?: string | null; text: string | null; audioUrl: string | null; recordingId?: number | null; approvedAt?: Date | null; googleRecordingId?: number | null; lineSet?: string | null };

/**
 * The fingerprint of a combined recording's lines (Hark's review 2, item 1): each line in order with its approved
 * words and its recording. Saved when the combined recording is put on the line; if it no longer matches, the lines
 * changed and the separate lines play instead.
 */
export function lineSetFingerprint(id: string, overrides: PromptOverrides): string {
  const parts = MENU_COMBOS[id] ?? [];
  const desc = parts.map((ref) => {
    if (!(ref in PROMPTS)) return ref;
    const o = overrides[ref as PromptKey];
    return `${ref}=${(o?.text?.trim() || PROMPTS[ref as PromptKey].text).replace(/\s+/g, " ")}#${o?.recordingId ?? ""}`;
  });
  let h = 5381;
  const str = desc.join("|");
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return `v1:${parts.length}:${h.toString(36)}`;
}

/** Is the combined recording still made for these lines? An older one with no fingerprint keeps playing (as before). */
export function wholeCurrent(id: string, overrides: PromptOverrides): boolean {
  const saved = overrides[`whole_${id}` as PromptKey]?.lineSet;
  return !saved || saved === lineSetFingerprint(id, overrides);
}
export type PromptOverrides = Partial<Record<PromptKey, PromptOverride>>;

/** Hotline A item 8: of these recordings, the ones with audio stored (a size above zero). */
async function recordingsWithAudio(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const r = schema.promptRecordings;
  const rows = await db
    .select({ id: r.id })
    .from(r)
    .where(and(inArray(r.id, ids), sql`${r.sizeBytes} > 0`));
  return new Set(rows.map((x) => x.id));
}

/*
 * Deep check Dec 2, 2026, item 6 (M): every phone step read every recording row again (3 or more queries). Admin
 * "phoneCacheSeconds" (0 = off, today) keeps the built result for that many seconds. Nothing goes stale: each step
 * still asks the database one cheap question (a fingerprint of everything the result is built from: the line rows,
 * the uploads, the confirmed words, the switches it reads, the rental names), and any change there, from any Admin
 * page, builds it again at once.
 */
let promptCache: { at: number; fp: string; out: PromptOverrides } | null = null;
let cacheSecondsSeen = 0;
const CACHE_KEYS = ["achirdWholeLine", "googleLiveVoice", "recordingFlags", "phoneCacheSeconds"];
const cacheSecs = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 300) : 0;
};
async function promptsFingerprint(): Promise<{ fp: string; secs: number }> {
  const r = (
    await db.execute(sql`SELECT
      (SELECT md5(coalesce(string_agg(v::text, '|' ORDER BY v.key), '')) FROM voice_prompts v) AS p,
      (SELECT count(*)::text || ':' || coalesce(max(id), 0)::text || ':' || coalesce(sum(size_bytes), 0)::text || ':' || count(*) FILTER (WHERE complete)::text FROM prompt_recordings) AS r,
      (SELECT md5(coalesce(string_agg(c::text, '|' ORDER BY c.key), '')) FROM recording_slots c) AS c,
      (SELECT md5(coalesce(string_agg(s.key || '=' || s.value::text, '|' ORDER BY s.key), '')) FROM app_settings s WHERE s.key IN ('achirdWholeLine', 'googleLiveVoice', 'recordingFlags', 'phoneCacheSeconds', 'studioScheduleOn', 'studioSchedules')) AS s,
      (SELECT md5(coalesce(string_agg(d.id::text || d.name, '|' ORDER BY d.id), '')) FROM products d) AS d,
      (SELECT value::text FROM app_settings WHERE key = 'phoneCacheSeconds') AS secs`)
  ).rows[0] as Record<string, string | null>;
  const secs = r.secs == null ? 0 : cacheSecs(JSON.parse(r.secs));
  // the New York date too: a scheduled recording (Recording Studio item 35) changes when the day changes
  const { todayISO } = await import("@/lib/dates");
  return { fp: [r.p, r.r, r.c, r.s, r.d, todayISO()].join("/"), secs };
}
/** For tests: forget the cached recordings. */
export function _resetPromptCacheForTests() {
  promptCache = null;
  cacheSecondsSeen = 0;
}

export async function loadPromptOverrides(): Promise<PromptOverrides> {
  if (cacheSecondsSeen <= 0) return buildPromptOverrides(); // off (today): exactly as before
  try {
    const { fp, secs } = await promptsFingerprint();
    cacheSecondsSeen = secs;
    if (secs > 0 && promptCache && promptCache.fp === fp && Date.now() - promptCache.at < secs * 1000) return promptCache.out;
    const out = await buildPromptOverrides();
    promptCache = secs > 0 && EXTRAS.has(out) ? { at: Date.now(), fp, out } : null; // a failed build is never kept
    return out;
  } catch (e) {
    console.error("[prompts] cache check failed, reading every recording row", e);
    promptCache = null;
    return buildPromptOverrides();
  }
}

async function buildPromptOverrides(): Promise<PromptOverrides> {
  try {
    // Recording Studio item 35 (Dec 4, 2026): with the Owner's switch studioScheduleOn (Off today), a slot plays its
    // scheduled recording on the days its rule covers; the checks below still apply (a finished upload for that slot)
    const { applySchedule } = await import("@/lib/studio/schedule");
    const { getSettings } = await import("@/lib/settings");
    const st = (await getSettings().catch(() => ({}))) as Record<string, unknown>;
    const rows0 = applySchedule(await db.select().from(schema.voicePrompts), st, new Date(), (key) => ({ key, text: null, audioUrl: null, recordingId: null, approvedAt: null, lineSet: null, updatedAt: new Date(0), updatedBy: null }) as unknown as typeof schema.voicePrompts.$inferSelect);
    // Nov 25, 2026 (stray numbers on the live line): a slot plays only a finished upload made FOR THAT SLOT and put on
    // the line with "Use this one". Anything else (another slot's file, an unfinished upload) is ignored here.
    const inUse = rows0.map((r) => r.recordingId).filter((x): x is number => Boolean(x));
    const recs = inUse.length
      ? await db.select({ id: schema.promptRecordings.id, key: schema.promptRecordings.promptKey, complete: schema.promptRecordings.complete, source: schema.promptRecordings.source, wording: schema.promptRecordings.wording, at: schema.promptRecordings.createdAt }).from(schema.promptRecordings).where(inArray(schema.promptRecordings.id, inUse))
      : [];
    const okRec = new Map(recs.map((r) => [r.id, r]));
    // Hotline A item 8 (Dec 1, 2026): a recording plays only when its audio is really stored (a row marked finished
    // with no audio bytes played silence); otherwise the line falls back to the voice, as for no recording
    const withAudio = await recordingsWithAudio(inUse);
    // Extra check HP1 (Nov 27, 2026): an upload made on a line's earlier line (the old laser instructions for laser
    // parts 1-3) counts as made for it, the same rule as "Use this one" in Admin, so what Admin shows live is played
    const { recordingKeysFor } = await import("@/lib/prompt-recordings");
    const rows = rows0.map((r) => {
      const rec = r.recordingId ? okRec.get(r.recordingId) : undefined;
      const good = Boolean(rec && rec.complete && rec.source === "upload" && recordingKeysFor(r.key).includes(rec.key) && withAudio.has(rec.id));
      if (r.recordingId && !good) console.warn(`[voice] slot ${r.key} points at recording #${r.recordingId}, which is not a finished upload for that slot: not played`);
      // Abraham, Nov 30, 2026, 1:00 PM ET: a line whose words changed must be recorded again; an older upload is not
      // played (it says the old words), the live voice says the new words until Hark uploads the new recording
      const changedAt = rerecordFrom(r.key);
      // and wording saved in Admin before the change is the old wording too: the new default is spoken
      const oldText = Boolean(changedAt && r.text && r.updatedAt && new Date(r.updatedAt).getTime() < changedAt.getTime());
      const r1 = oldText ? { ...r, text: null } : r;
      if (good && rec && changedAt && rec.at.getTime() < changedAt.getTime()) return { ...r1, recordingId: null, audioUrl: null };
      return good ? r1 : { ...r1, recordingId: null };
    });
    const out: PromptOverrides = {};
    // Abraham, Nov 30, 2026, 10:17 PM ET: the words a price line's whole recording says (saved with the upload; for an
    // older upload, the text Abraham confirmed before it was recorded), so it keeps playing while the price is the same
    const priceRows = rows.filter((r) => r.recordingId && r.key in PROMPTS && (PROMPTS[r.key as PromptKey] as PromptDef).vars?.includes("price"));
    const confirmed = priceRows.length ? new Map((await db.select().from(schema.recordingSlots)).map((c) => [c.key, c])) : new Map();
    const saidBy = (r: (typeof rows)[number]) => {
      const rec = okRec.get(r.recordingId!);
      const c = confirmed.get(r.key);
      return rec?.wording ?? (c?.confirmedText && c.confirmedAt && rec && c.confirmedAt.getTime() <= rec.at.getTime() ? c.confirmedText : null);
    };
    for (const r of rows) {
      if (r.key in PROMPTS) out[r.key as PromptKey] = { text: r.text, audioUrl: r.audioUrl, recordingId: r.recordingId, approvedAt: r.approvedAt, lineSet: r.lineSet ?? null, ...(priceRows.includes(r) ? { recordedWords: saidBy(r) } : {}) };
    }
    // Google voice recordings made when a wording was approved: played instead of the live voice, but only while the
    // wording is still exactly the one recorded (an edit falls back to the live voice until it's recorded again)
    // Deep check Nov 30 03:00 Z30: only the newest Google recording of each line's each wording (the one this loop would
    // pick anyway), not every version ever made, on every phone step
    const google = (
      // Hotline A item 8: only a Google recording whose audio is stored (one with no audio bytes is never picked)
      await db.execute(sql`SELECT DISTINCT ON (prompt_key, wording) id, prompt_key AS key, wording FROM prompt_recordings WHERE source = 'google' AND complete = true AND size_bytes > 0 ORDER BY prompt_key, wording, created_at DESC, id DESC`)
    ).rows as { id: number; key: string; wording: string | null }[];
    for (const g of google) {
      if (!(g.key in PROMPTS)) continue;
      const k = g.key as PromptKey;
      const o = (out[k] ??= { text: null, audioUrl: null });
      if (o.googleRecordingId) continue;
      if (g.wording === (o.text?.trim() || PROMPTS[k].text)) o.googleRecordingId = g.id;
    }
    // Hark's recordings for pieces, numbers, letters and rental names (Abraham, Nov 15, 2026), and the Owner's
    // "Achird for the whole line" switch: used to put lines with changing parts together (see composeClips)
    const clips: Record<string, number> = {};
    // a whole line used as another line's piece (PIECE_ALIAS, e.g. shabbes_cutoff_part1) is a clip too
    const aliasTargets = new Set(Object.values(PIECE_ALIAS));
    for (const r of rows) if (r.recordingId && (!(r.key in PROMPTS) || aliasTargets.has(r.key))) clips[r.key] = r.recordingId;
    // Hall slots (Abraham, Dec 4, 2026, fixed key names): the words each whole hall list or hall address was recorded
    // for, so a recording plays only while the Directory still gives those exact words
    const clipWords: Record<string, string> = {};
    for (const r of rows) if (r.recordingId && /^(whole_hall_|hall_address:)/.test(r.key)) clipWords[r.key] = okRec.get(r.recordingId)?.wording ?? "";
    const sets = await db.select().from(schema.appSettings).where(inArray(schema.appSettings.key, CACHE_KEYS));
    const sw = sets.find((x) => x.key === "achirdWholeLine");
    const gl = sets.find((x) => x.key === "googleLiveVoice");
    cacheSecondsSeen = cacheSecs(sets.find((x) => x.key === "phoneCacheSeconds")?.value ?? 0);
    const items = (await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products)).map((p) => ({ id: p.id, name: p.name }));
    // Hall recording slots (Dec 4, 2026): the Directory halls whose name is recorded ("hall:<id>")
    const hallIds = Object.keys(clips).map((k) => /^hall:(\d+)$/.exec(k)?.[1]).filter((x): x is string => Boolean(x)).map(Number);
    const halls = hallIds.length ? (await db.select({ id: schema.directoryEntries.id, name: schema.directoryEntries.lastName }).from(schema.directoryEntries).where(inArray(schema.directoryEntries.id, hallIds))) : [];
    // Abraham, Nov 29, 2026, 3:40 PM: lines whose words a changed setting made wrong (src/lib/recording-flags.ts)
    const fl = sets.find((x) => x.key === "recordingFlags");
    let flags: FlagForPlay[] = [];
    try {
      const raw = fl?.value ?? "[]";
      const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as (FlagForPlay & { toRaw?: string; oldWords?: string | null })[];
      // Deep check Nov 30 06:00 A1 (Y6 / Z33 rest): a flag saved before c4637400 with a hold of 100+ minutes has no new
      // words (the old number forms stopped at 99), so the whole old "ten minutes" recording kept playing, and saving
      // the same value again changes nothing. The new words are made here from the recorded words, only the number
      // changed (Abraham's approved sentence), as a new save does.
      const rf = Array.isArray(v) && v.some((f) => !f.newWords && f.source?.startsWith("setting:")) ? await import("@/lib/recording-flags") : null;
      flags = Array.isArray(v)
        ? v.map((f) => {
            const to = f.toRaw ?? f.to;
            let newWords = f.newWords;
            if (!newWords && rf && f.source?.startsWith("setting:")) {
              const said = f.oldWords ?? (out[f.slot as PromptKey]?.text?.trim() || (PROMPTS as Record<string, { text: string }>)[f.slot]?.text) ?? null;
              const fromRaw = (f as { fromRaw?: string }).fromRaw ?? rf.MADE_WITH_DEFAULTS[rf.valueKey(f.slot, f.source)] ?? "";
              newWords = rf.wordsWithValue(said, f.source, fromRaw, String(to ?? ""));
            }
            return { ...f, to, newWords, recorded: f.oldWords ?? null };
          })
        : [];
    } catch {
      flags = [];
    }
    // M7 alternative (Dec 3, 2026): what a changing part does when one of its word clips is missing (today: that word
    // in the computer voice)
    const [mc] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "missingClipMode")).limit(1);
    EXTRAS.set(out, { clips, clipWords, achird: sw?.value === true, googleLive: gl?.value === true && Boolean(process.env.GOOGLE_TTS_API_KEY), items, halls, flags, missingClip: missingClipModeOf(mc?.value) });
    return out;
  } catch (e) {
    console.error("Could not load prompt overrides, using defaults", e);
    return {};
  }
}

type Extras = { clips: Record<string, number>; clipWords?: Record<string, string>; achird: boolean; googleLive: boolean; items: { id: number; name: string }[]; halls?: { id: number; name: string }[]; flags?: (FlagForPlay & { recorded?: string | null })[]; missingClip?: MissingClipMode };

/**
 * M7 alternative (Owner options, Dec 3, 2026). The decision stays: numbers, letters and street names are recorded as
 * clips. What a changing part (a price, a date, a street) does when one of its word clips has no recording yet:
 *  - "computer_word" (the starting value, today): that one word is said by the computer voice, the rest play;
 *  - "skip_word": that word is left out, the recorded words play;
 *  - "whole_line": the whole line is said the way a line with no recordings is (the computer voice, or the paid
 *    Google voice only when it is already switched on).
 */
export const MISSING_CLIP_MODES = ["computer_word", "skip_word", "whole_line"] as const;
export type MissingClipMode = (typeof MISSING_CLIP_MODES)[number];
export const missingClipModeOf = (v: unknown): MissingClipMode => {
  const raw = v && typeof v === "object" && "v" in (v as object) ? (v as { v: unknown }).v : v;
  return (MISSING_CLIP_MODES as readonly string[]).includes(String(raw)) ? (raw as MissingClipMode) : "computer_word";
};
/** For tests: the missing-clip answer for these prompts (as loadPromptOverrides reads it from the settings). */
export const _setMissingClipForTests = (overrides: PromptOverrides, mode: MissingClipMode) => {
  const x = EXTRAS.get(overrides);
  if (x) x.missingClip = mode;
};
const EXTRAS = new WeakMap<PromptOverrides, Extras>();

/**
 * A line whose words a changed Admin setting made wrong (Abraham, Nov 29, 2026, 3:40 PM): until its new recording is
 * uploaded it plays the Owner's choice for it (A: the new computer voice clip of the exact new words; B: the split
 * recordings with the value filled in), never the old recording. Null when the line is not flagged.
 */
export function flagPieces(overrides: PromptOverrides, key: string): LinePiece[] | null {
  const x = EXTRAS.get(overrides);
  // a words-changed line put together from new pieces plays them already (playable false: listed in Admin only)
  const flag = x?.flags?.find((f) => f.slot === key && f.newWords && (f as { playable?: boolean }).playable !== false);
  return flag ? flagPlayback(flag, x!.clips, promptRecordingLink, flag.recorded) : null;
}
/** Option B is on (Owner switch on, and GOOGLE_TTS_API_KEY in Vercel). */
export const googleLiveOn = (overrides: PromptOverrides) => Boolean(EXTRAS.get(overrides)?.googleLive);

/**
 * A line with changing parts, put together from Hark's recordings: each fixed piece, then each changing part as
 * numbers, letters, words or a rental name. Only when the Owner has turned on "Achird for the whole line" and every
 * part has a recording; otherwise null, and the line is spoken in the live voice as before.
 */
/**
 * A line put together piece by piece (Abraham, Nov 23, 2026: "use ALL uploaded recordings"): every piece with an
 * uploaded recording plays it; only a piece with no recording is said by the live voice. Null when nothing at all is
 * recorded (the line is then said the usual way).
 */
export type LinePiece = { url: string } | { say: string };
/** What a word slot says in the live voice when it has no recording: "word:twenty five" -> "twenty five", "letter:y" -> "y". */
export function slotSpoken(k: string, items: { id: number; name: string }[] = []): string {
  if (k.startsWith("zip:")) return k.slice(4).split("").join(" ");
  // An item's name slot with no recording: the item's name (Nov 25, 2026: it was said as its database id, "23")
  const item = /^item:(\d+)(:plural)?$/.exec(k);
  if (item) {
    const it = items.find((i) => i.id === Number(item[1]));
    if (it) return item[2] ? pluralName(it.name) : it.name;
  }
  return k.replace(/^[a-z]+:/, "").replace(/^(\d+):plural$/, "$1").replace(/_/g, " ");
}
/**
 * What a piece of a pieced line says in the live voice when it has no recording (deep check Nov 29 05:58): its own slot's
 * words, its alias slot's words, a shared piece's words ("piece:one_item" -> "one, item"), or for "key#n" the n-th fixed
 * part of that slot's words. Only one of two pieces recorded used to play that one and leave the other silent.
 */
export function pieceFallbackText(overrides: PromptOverrides, k: string): string {
  const all = PROMPTS as Record<string, { text: string }>;
  for (const key of [k, PIECE_ALIAS[k]].filter(Boolean) as string[]) {
    const t = overrides[key as PromptKey]?.text?.trim() || all[key]?.text;
    if (t) return t;
    const shared = SHARED_PIECES.find((p) => p.key === key);
    if (shared) return shared.text;
  }
  const m = /^(.+)#(\d+)$/.exec(k);
  if (m && all[m[1]]) {
    const base = overrides[m[1] as PromptKey]?.text?.trim() || all[m[1]].text;
    const fixed = base.split(/\{[a-z0-9_]+\}/i).map((x) => x.trim().replace(/^[,;:.]\s*/, "").replace(/[,;:]$/, "").trim()).filter((x) => /[a-z]/i.test(x));
    return fixed[Number(m[2]) - 1] ?? "";
  }
  return "";
}
export function composeMixed(overrides: PromptOverrides, key: PromptKey, vars: Record<string, string | number> = {}, opts: { liveValues?: boolean } = {}): LinePiece[] | null {
  const x = EXTRAS.get(overrides);
  if (!x) return null;
  // Abraham, Nov 24, 2026: a one-piece number ("twenty five") is never glued from "twenty" + "five"; with no recording
  // it is said in the live voice (and listed in the call log)
  const clip = (k: string): string[] | null => {
    const id = x.clips[k];
    return id ? [promptRecordingLink(id)] : null;
  };
  const out: LinePiece[] = [];
  const parts0 = (PROMPTS[key] as PromptDef).parts;
  if (parts0) {
    for (const k of parts0) {
      const id = x.clips[PIECE_ALIAS[k] ?? k];
      if (id) out.push({ url: promptRecordingLink(id) });
      else out.push({ say: pieceFallbackText(overrides, k) });
    }
  } else {
    const template = overrides[key]?.text?.trim() || PROMPTS[key].text;
    const parts = template.split(/(\{[a-z0-9_]+\})/i).map((p) => p.trim().replace(/^[,;:]\s*/, "")).filter((p) => p && (/^\{/.test(p) || /[a-z]/i.test(p)));
    let piece = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      const p = parts[pi];
      const v = /^\{([a-z0-9_]+)\}$/i.exec(p);
      if (!v) {
        piece++;
        // A whole recording stands for this word and the value after it (box 154: "item seven two zero one" for
        // "item {number}", Nov 24, 2026): the word is not said twice
        const next = /^\{([a-z0-9_]+)\}$/i.exec(parts[pi + 1] ?? "");
        const whole = next ? vars[`@${next[1]}`] : undefined;
        if (whole && x.clips[String(whole)] && /^[,\s]*item$/i.test(p)) {
          out.push({ url: promptRecordingLink(x.clips[String(whole)]!) });
          pi++; // the value is in that recording
          continue;
        }
        const id = x.clips[PIECE_ALIAS[`${key}#${piece}`] ?? `${key}#${piece}`];
        out.push(id ? { url: promptRecordingLink(id) } : { say: p });
        continue;
      }
      const value = String(vars[v[1]] ?? "");
      // MN-08 (achird_fixed_puck_live): every changing part is said by the computer voice, never from word recordings
      if (opts.liveValues) {
        if (value.trim()) out.push({ say: value });
        continue;
      }
      const words = wordSlotsFor(value, x.items, x.halls);
      // M7 alternative: the whole line the usual way when a word clip is missing (Owner's choice; not today's)
      if (words && x.missingClip === "whole_line" && words.some((w) => !clip(w))) return null;
      // Word by word (Abraham, Nov 24, 2026): every word with a recording plays it; only a missing word is said live
      if (words) words.forEach((w) => {
        const u = clip(w);
        if (u) u.forEach((url) => out.push({ url }));
        else if (x.missingClip === "skip_word") return; // M7 alternative: the missing word is left out
        else out.push({ say: w.startsWith("item:") ? value : slotSpoken(w, x.items) }); // an item: its name as given, never its id
      });
      else if (value.trim()) out.push({ say: value });
    }
  }
  const merged = out.filter((p) => !("say" in p) || p.say.trim());
  return merged.some((p) => "url" in p) ? merged : null;
}

export function composeClips(overrides: PromptOverrides, key: PromptKey, vars: Record<string, string | number> = {}): string[] | null {
  // Nov 22, 2026: Hark's recordings (Puck) put the line together whenever every part is recorded; the Achird switch
  // stays off until every prompt is recorded (Abraham)
  const x = EXTRAS.get(overrides);
  if (!x) return null;
  const parts0 = (PROMPTS[key] as PromptDef).parts;
  if (parts0) {
    const ids = parts0.map((k) => x.clips[PIECE_ALIAS[k] ?? k]);
    return ids.every(Boolean) ? ids.map((id) => promptRecordingLink(id)) : null;
  }
  const template = overrides[key]?.text?.trim() || PROMPTS[key].text;
  const parts = template.split(/(\{[a-z0-9_]+\})/i).map((p) => p.trim().replace(/^[,;:]\s*/, "")).filter((p) => p && (/^\{/.test(p) || /[a-z]/i.test(p)));
  const urls: string[] = [];
  let piece = 0;
  for (const p of parts) {
    const v = /^\{([a-z0-9_]+)\}$/i.exec(p);
    if (!v) {
      piece++;
      const id = x.clips[PIECE_ALIAS[`${key}#${piece}`] ?? `${key}#${piece}`];
      if (!id) return null;
      urls.push(promptRecordingLink(id));
      continue;
    }
    const words = wordSlotsFor(String(vars[v[1]] ?? ""), x.items, x.halls);
    if (!words) return null;
    for (const w of words) {
      const id = x.clips[w];
      if (!id) return null;
      urls.push(promptRecordingLink(id));
    }
  }
  return urls;
}

/** Words said live (numbers, a key) from Hark's word recordings, when the Owner's Achird switch is on and all are recorded. */
/** Hark's recordings for these slot keys, in order; null when any one is missing (then the computer voice says it). */
/** A hall slot's recording (fixed key name), only when it was recorded for exactly these words; null otherwise. */
export function clipUrlFor(overrides: PromptOverrides, key: string, words: string): string | null {
  const x = EXTRAS.get(overrides);
  const id = x?.clips[key];
  if (!x || !id || (x.clipWords?.[key] ?? "").trim() !== words.trim()) return null;
  return promptRecordingLink(id);
}

export function clipUrls(overrides: PromptOverrides, keys: string[]): string[] | null {
  const x = EXTRAS.get(overrides);
  if (!x || !keys.length) return null;
  const ids = keys.map((k) => x.clips[k]);
  return ids.every(Boolean) ? ids.map((id) => promptRecordingLink(id)) : null;
}

/**
 * Any text played word by word from the recordings (Abraham, Nov 24, 2026: Key 7 hours, and every other place that
 * used to say numbers live): each word with a recording plays it; only a missing word is said live (neighbors joined).
 * Null when nothing at all is recorded (the caller says the whole text live).
 */
export function textPieces(overrides: PromptOverrides, text: string): LinePiece[] | null {
  const x = EXTRAS.get(overrides);
  if (!x) return null;
  const words = wordSlotsFor(text, x.items, x.halls);
  if (!words) return null;
  const out: LinePiece[] = [];
  // M7 alternative: the whole text the usual way when a word clip is missing (Owner's choice; not today's)
  if (x.missingClip === "whole_line" && words.some((w) => !x.clips[w])) return null;
  for (const w of words) {
    const id = x.clips[w];
    if (id) out.push({ url: promptRecordingLink(id) });
    else if (x.missingClip === "skip_word") continue; // M7 alternative: the missing word is left out
    else {
      const last = out[out.length - 1];
      if (last && "say" in last) last.say = `${last.say} ${slotSpoken(w, x.items)}`;
      else out.push({ say: slotSpoken(w, x.items) });
    }
  }
  return out.some((p) => "url" in p) ? out : null;
}

export function liveClips(overrides: PromptOverrides, text: string): string[] | null {
  const x = EXTRAS.get(overrides);
  if (!x) return null;
  const words = wordSlotsFor(text, x.items, x.halls);
  if (!words) return null;
  const urls: string[] = [];
  for (const w of words) {
    const id = x.clips[w];
    if (!id) return null;
    urls.push(promptRecordingLink(id));
  }
  return urls;
}

export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Text for a prompt key: admin override if set, else default. */
export function promptText(overrides: PromptOverrides, key: PromptKey, vars?: Record<string, string | number>) {
  const t = overrides[key]?.text?.trim();
  // Hotline Deep Check A item 60 (Dec 2026): an Admin wording with a mistyped changing part ("{nmae}" for "{name}") was
  // spoken aloud, braces and all, and the real value was never said. Such a wording is not used: the line's own words
  // play (or are sent) until it is corrected in Admin.
  return fill(t && !unknownParts(key, t).length ? t : PROMPTS[key].text, vars);
}

/** The {parts} in a wording that this line never fills in (a typo such as {nmae}). */
export function unknownParts(key: PromptKey, text: string): string[] {
  const def = PROMPTS[key] as PromptDef;
  const known = new Set([...(def.vars ?? []), ...[...def.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])]);
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !known.has(k));
}

/** Lines with changing parts (names, emails, dates, totals) and consent lines always stay live Google voice. */
export function promptRecordable(key: PromptKey): boolean {
  const def = PROMPTS[key] as PromptDef;
  return !def.vars?.length && !def.textOnly && !def.parts;
}

/** Waiting for Abraham's OK: never plays on the phone line until he approves it in Admin. */
export function promptWaiting(overrides: PromptOverrides, key: PromptKey): boolean {
  return Boolean((PROMPTS[key] as PromptDef).pending) && !overrides[key]?.approvedAt;
}

/**
 * Item 10 (for Admin's publish check on payLinkReopenRule "next_working_day"): the next working day closing line slots
 * whose words Abraham approved, by the same test the phone uses before it plays them (promptWaiting).
 */
export async function approvedNwdLines(overrides?: PromptOverrides): Promise<Set<string>> {
  const o = overrides ?? (await loadPromptOverrides());
  return new Set((["closing_line_nwd", "yt_closing_line_nwd"] as const).filter((k) => !promptWaiting(o, k)));
}

/** A text or email wording from Hotline prompts (Admin edits included), filled in. */
export async function messageText(key: PromptKey, vars?: Record<string, string | number>) {
  return promptText(await loadPromptOverrides(), key, vars);
}

/** The price a recording's words say ("... for $10, press 1." -> 1000 cents), or null. */
export function recordedPriceCents(words: string | null | undefined): number | null {
  const m = /\$(\d+)(?:\.(\d\d))?/.exec(String(words ?? ""));
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : null;
}
/**
 * A price line's whole uploaded recording, while the price now is the price it was recorded with (Abraham, Nov 30,
 * 2026, 10:17 PM ET: "As long as it is not changed, use the default recording."); else null (the pieces play).
 */
export function wholeAtPrice(overrides: PromptOverrides, key: PromptKey, cents: number): string | null {
  const o = overrides[key];
  if (!o?.recordingId) return null;
  const at = recordedPriceCents(o.recordedWords);
  return at !== null && at === cents ? promptRecordingLink(o.recordingId) : null;
}

/** Recorded audio for a prompt: Abraham's upload (Phone Recordings) if one is chosen, else none (the live Google voice). */
export function promptAudio(overrides: PromptOverrides, key: PromptKey): string | null {
  if (!promptRecordable(key)) return null;
  const o = overrides[key];
  if (o?.recordingId) return promptRecordingLink(o.recordingId); // Abraham's upload
  if (o?.googleRecordingId) return promptRecordingLink(o.googleRecordingId); // the Google voice recording of this wording
  return o?.audioUrl || null;
}


/*
 * "Bye for now!" (Abraham's phone rule, Nov 29, 2026, 3:35 PM ET): ONE shared recording, goodbye_bye_for_now, plays
 * every time the phone says it. A line whose text (code or Admin) ends with "Bye for now!" plays its own words without
 * them (its lead piece, key "<line>#lead"), a 0.3 s gap, then the shared piece; the computer voice does the same. The
 * Admin text keeps the whole sentence. Three lines were re-recorded with the shared "Bye for now!" inside, so their
 * uploaded recording plays as is (Hark, Nov 29, 2026).
 */
export const BYE_FOR_NOW_KEY = "goodbye_bye_for_now" as const;
// catalog_texted left the list on Nov 30, 2026 (12:29 AM ET): its new words are piece 1 only; the shared star line,
// "Thank you for calling Hup Up Attractions!" and "Bye for now!" follow as their own pieces
export const BYE_FULL_RECORDINGS: readonly string[] = ["disconnect_goodbye", "no_input_final"];
const BYE_END = /\s*bye for now!\s*$/i;
/** The words before "Bye for now!" when the text ends with it, else null. */
export function byeLead(text: string): string | null {
  return BYE_END.test(text) ? text.replace(BYE_END, "").trim() : null;
}
export const byeLeadKey = (key: string) => `${key}#lead`;
