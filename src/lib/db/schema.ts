import {
  pgTable,
  doublePrecision,
  numeric,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
  real,
  customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** Spoken in the phone menu, e.g. "Laser Tag and Inflatable Mazes" */
  spokenName: text("spoken_name").notNull().default(""),
  /** Keypad digit on the main phone menu (1-8). Null = hidden from phone menu. */
  ivrDigit: integer("ivr_digit").unique(),
  emoji: text("emoji").notNull().default("🎉"),
  imageUrl: text("image_url"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** What the phone voice reads when the caller presses "hear description" */
    spokenDescription: text("spoken_description").notNull().default(""),
    /** Size of the item, e.g. "15 by 15 feet" (Abraham, Nov 17, 2026); Admin now, the website once he approves */
    dimensions: text("dimensions").notNull().default(""),
    priceCents: integer("price_cents").notNull(),
    /** Units owned */
    quantity: integer("quantity").notNull().default(1),
    imageUrl: text("image_url"),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Size within its category (1 = smallest); the phone line offers the next size up or down when an item is booked */
    sizeOrder: integer("size_order"),
    active: boolean("active").notNull().default(true),
    /** In Garbage (Abraham, Nov 17, 2026): off the catalog list, website and phone menu until the Owner restores it */
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    /** Items that share one unit (Abraham, Nov 17, 2026: one maze, two maze items): booked together at most `quantity` a day */
    stockGroup: text("stock_group"),
    /** WF-5-13..16 / WF-12-2 (migration 0160): equipment details by the Owner's field names (staff only; itemDetailsOn) */
    details: jsonb("details").$type<Record<string, string>>().notNull().default({}),
    /** New plan WF-26 (migration 0176): the detail names the Owner marked public on this item; empty = all internal
     *  (src/lib/equipment-details-public.ts; read only while equipmentDetailsPublicOn is on) */
    detailsPublic: jsonb("details_public").$type<string[]>().notNull().default([]),
    /** Payments A57 (migration 0190): this item's own deposit in cents (used only with depositKind "perItem") */
    depositCents: integer("deposit_cents"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("products_category_idx").on(t.categoryId)],
);

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    /** Null until the caller tells us (records are auto-created from caller ID). */
    name: text("name"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    notes: text("notes"),
    /** New plan WF-4.2-4 (migration 0151): the customer's type, from the Owner's list (customerTypes); null = not set */
    customerType: text("customer_type"),
    /** Replied STOP: Twilio blocks every message from our number until START. */
    smsOptOut: boolean("sms_opt_out").notNull().default(false),
    /** A test entry (Abraham marks these instead of deleting them); left out of campaigns */
    isTest: boolean("is_test").notNull().default(false),
    marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
    marketingOptInAt: timestamp("marketing_opt_in_at", { withTimezone: true }),
    /** The customer's own time zone (IANA), as they told us; used for promotional quiet hours */
    timeZone: text("time_zone"),
    /** Where timeZone came from: web_form | phone | staff */
    timeZoneSource: text("time_zone_source"),
    timeZoneSetAt: timestamp("time_zone_set_at", { withTimezone: true }),
    /** Payments A67/A73/A60 (migration 0190): this customer's standing payment policy (an id from Admin's paymentPolicies list) */
    paymentPolicyId: text("payment_policy_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customers_phone_idx").on(t.phone)],
);


export const ORDER_STATUSES = [
  "HOLD",
  "PENDING_PAYMENT",
  "CONFIRMED",
  "DELIVERED",
  "PICKED_UP",
  "CANCELLED",
  /** Paid after its hold ended and the items were taken by someone else (Abraham, Nov 13, 2026): never confirmed by itself. */
  "NEEDS_ATTENTION",
  /** Staff hold (Abraham, Nov 26, 2026, 11:19 PM): reserved until hold_expires_at, Admin only (src/lib/staff-hold.ts) */
  "ON_HOLD",
  /** A staff hold whose time ran out (or released early): the items are free again; kept on record */
  "HOLD_EXPIRED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** PHONE: the hotline. POS: made by staff in Admin. WEB: the website's own booking (Placed By, Nov 30, 2026). */
export const CHANNELS = ["PHONE", "POS", "WEB"] as const;
export type Channel = (typeof CHANNELS)[number];

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    status: text("status").$type<OrderStatus>().notNull().default("HOLD"),
    channel: text("channel").$type<Channel>().notNull(),
    customerId: integer("customer_id").references(() => customers.id),
    /** Delivery day (the booked day). */
    eventDate: date("event_date", { mode: "string" }).notNull(),
    /** Pickup day = eventDate + 1. */
    pickupDate: date("pickup_date", { mode: "string" }).notNull(),
    deliveryAddress: text("delivery_address"),
    /** The caller said there is no unit and the directory has no household at that house (Nov 25, 2026): staff confirm before delivery */
    unitNotVerified: boolean("unit_not_verified").notNull().default(false),
    /** The number this order's texts go to (Nov 25, 2026); null = the customer's phone */
    textPhone: text("text_phone"),
    /**
     * Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): the staff member signed in to Admin who made the order, saved when
     * it is made and never edited (null id with role "owner" = the Owner's own sign-in, which has no staff row).
     */
    createdByStaffId: integer("created_by_staff_id"),
    createdByRole: text("created_by_role"),
    createdByName: text("created_by_name"),
    /** Driver for the delivery and for the pickup (Abraham, Nov 12, 2026); a Delivery login sees only its own stops. */
    /** Items taken out of an expired payment link because someone else booked them (Abraham, Nov 13, 2026); the
     *  customer is offered the nearest options for each. Kept on the order the link opens. */
    linkRemoved: jsonb("link_removed").$type<{ productId: number; qty: number; eventDate: string; name: string }[]>().notNull().default([]),
    deliveryDriverId: integer("delivery_driver_id"),
    pickupDriverId: integer("pickup_driver_id"),
    /** New plan WF-8-2 / WF-8-6 (migration 0150): the vehicle and the helper for each stop (vehiclesOn) */
    deliveryVehicleId: integer("delivery_vehicle_id"),
    pickupVehicleId: integer("pickup_vehicle_id"),
    deliveryHelperId: integer("delivery_helper_id"),
    pickupHelperId: integer("pickup_helper_id"),
    deliveryTime: text("delivery_time"),
    /** WF-4.4-3 (migration 0162): venue, on-site contact and phone, event type, surface, power, guests (staff only; eventDetailsOn) */
    eventDetails: jsonb("event_details").$type<Record<string, string>>().notNull().default({}),
    /** Payments A74 (migration 0190): the customer's purchase order number (staff; poNumberOn) */
    poNumber: text("po_number"),
    /** Payments A61 (migration 0193): this order's own deposit in cents, set by the Owner (depositPerOrderOn) */
    depositOverrideCents: integer("deposit_override_cents"),
    /** Payments A65 (migration 0193): this order's own payment policy (paymentPolicyPerOrderOn), else the customer's */
    paymentPolicyId: text("payment_policy_id"),
    /** Payments A85 (migration 0193): cash left off this order's pay page (cashPerOrderOn) */
    cashHidden: boolean("cash_hidden").notNull().default(false),
    /** CR-A-315 (migration 0171): a note the customer may see (pay page), apart from the staff-only notes; customerNoteOn */
    customerNote: text("customer_note"),
    /** "Delivery info" (decision 13, Nov 30, 2026, 10:44 PM ET): extra details for the delivery team, edited by staff */
    deliveryInfo: text("delivery_info"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    /** Delivery zone at checkout: kj ($10) | area ($15). Set when the order is priced. */
    deliveryZone: text("delivery_zone"),
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
    /** Which map service placed the house (google | census | openstreetmap | town = not confirmed yet) (Nov 27, 2026) */
    addressSource: text("address_source"),
    /** Deep check M26 (Nov 27, 2026): the Sola reference whose "paid" notice went out (claimed once) */
    paidNoticeRef: text("paid_notice_ref"),
    /** Sales tax rate used (percent, e.g. "8.125") and amount, on items + delivery */
    taxPercent: text("tax_percent"),
    taxCents: integer("tax_cents").notNull().default(0),
    /** Tax exempt (Abraham, Nov 26, 2026, 9:56 PM; Nov 29, 5:32 PM): a school or organization with a New York exempt
     *  certificate (ST-119.1) or a government purchase order: no sales tax; no delivery until the certificate file
     *  is attached (exemptFileId, in book_files). exemptNumber: the 6-digit exempt organization number (EX-######). */
    taxExempt: boolean("tax_exempt").notNull().default(false),
    exemptNumber: text("exempt_number"),
    exemptFileId: integer("exempt_file_id"),
    /** When the blank ST-119.1 was last sent to the customer (sent once by itself, again with the button) */
    exemptFormSentAt: timestamp("exempt_form_sent_at", { withTimezone: true }),
    /** Items + delivery + tax: what the payment link charges. Null for orders priced before this existed. */
    totalCents: integer("total_cents"),
    paidCents: integer("paid_cents").notNull().default(0),
    /** Orders paid together with one charge (several rental days on one call) share the first order's id here */
    paymentGroupId: integer("payment_group_id"),
    /** Offers (Abraham, Nov 17, 2026): the discount already taken off subtotal_cents, and which offer */
    offerDiscountCents: integer("offer_discount_cents").notNull().default(0),
    offerNote: text("offer_note"),
    /** Price on an order by hand (new plan item 58, Dec 2, 2026): the rentals amount the Owner set, with the reason, who
     *  and when. Null = the usual price. Sales tax is still worked out on it; offers do not apply on top. */
    handPriceCents: integer("hand_price_cents"),
    handPriceReason: text("hand_price_reason"),
    handPriceBy: text("hand_price_by"),
    handPriceAt: timestamp("hand_price_at", { withTimezone: true }),
    /** Custom-amount services added by staff (Abraham, Nov 26, 2026): their total and the sales tax on the taxable ones.
     *  Both are already inside tax_cents and total_cents once the order is priced. */
    servicesCents: integer("services_cents").notNull().default(0),
    servicesTaxCents: integer("services_tax_cents").notNull().default(0),
    /** A closed day booked from the day before to the day after (Nov 20, 2026): charged as this many days */
    spanDays: real("span_days"),
    /** New plan CR-5 (migration 0175): the same span as an exact number (two decimals), written and read only while
     *  fractionalSpanOn is on (src/lib/span-days.ts). span_days is still written either way. */
    spanDaysExact: numeric("span_days_exact", { precision: 5, scale: 2 }),
    /** When the customer first opened the payment link (Abraham, Nov 17, 2026: then 4 more minutes, once) */
    linkOpenedAt: timestamp("link_opened_at", { withTimezone: true }),
    /** Who sent the last payment link (Abraham, Nov 26, 2026, 14:04): "phone" (the phone line's hold, 10 minutes) or
     *  "admin" (staff in Admin or New booking, 25 minutes). Null = by the order's channel. The pay page says this hold. */
    linkHoldKind: text("link_hold_kind"),
    /** sola | cash | check | other */
    paymentMethod: text("payment_method"),
    solaRefNum: text("sola_ref_num"),
    /** Sola's last answer for this order (Abraham, Nov 12, 2026): "approved" | "declined", when, and the card's last 4 only */
    paymentResult: text("payment_result"),
    paymentResultAt: timestamp("payment_result_at", { withTimezone: true }),
    cardLast4: text("card_last4"),
    /** Phone keypad payment through Stripe (Twilio Pay in the payment subaccount): Stripe's payment ID */
    stripePaymentId: text("stripe_payment_id"),
    /** Refunded through Stripe from Admin (or Stripe's dashboard): Refunded / Partly refunded */
    refundedCents: integer("refunded_cents").notNull().default(0),
    /** Decision 88 / D17 (Abraham, Nov 30, 2026, 9:14 PM ET): refunds staff added back to the balance due (charged again) */
    refundDueAgainCents: integer("refund_due_again_cents").notNull().default(0),
    notes: text("notes"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    callSid: text("call_sid"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** New plan CR-4 (migration 0174): archived by the Owner (hidden from the order lists, everything kept) and by whom;
     *  null = not archived. Read only while orderArchiveOn is on (src/lib/order-archive.ts). */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: text("archived_by"),
  },
  (t) => [
    index("orders_event_date_idx").on(t.eventDate),
    index("orders_status_idx").on(t.status),
    index("orders_call_sid_idx").on(t.callSid), index("orders_payment_group_idx").on(t.paymentGroupId),
    // O-18 (Dec 2, 2026): migration 0121
    index("orders_customer_idx").on(t.customerId),
    index("orders_pickup_date_idx").on(t.pickupDate),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    qty: integer("qty").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    /** WF-27 (migration 0170): the price rule and its version that priced this line; null = not recorded (switch priceRuleVersionsOn Off) */
    priceRule: jsonb("price_rule").$type<{ id: string; name: string; version: number; unitCents: number; at: string } | null>(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId)],
);

/**
 * Custom-amount services on an order (Abraham, Nov 26, 2026): e.g. "Extra setup" or "Late pickup fee", added by the
 * Owner or Secretary in Admin. Each is its own line (Service 1, 2, ... in the order added), shown by name and amount.
 * Not inventory: never touches the calendar or stock. locked_at = a payment was taken while it was on the order.
 */
export const orderServices = pgTable(
  "order_services",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amountCents: integer("amount_cents").notNull(),
    note: text("note"),
    showNoteOnReceipt: boolean("show_note_on_receipt").notNull().default(false),
    taxable: boolean("taxable").notNull().default(true),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_services_order_idx").on(t.orderId)],
);

/**
 * The Services list (Abraham, Nov 30, 2026, 10:38 PM ET): services the Owner can add to any order (Delivery, Setup...),
 * each with its price, taxable yes or no, and on or off. Adding one to an order copies its name, price and tax choice
 * onto the order (order_services), so a later price change never changes an order already made.
 */
export const serviceCatalog = pgTable("service_catalog", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  /** Each additional item's price (Abraham, Dec 1, 2026, 3:49 PM ET: Setup "$90 for first and $35 for additional");
   *  null = no extra charge for more items */
  additionalPriceCents: integer("additional_price_cents"),
  /** Outside Kiryas Joel the first item costs this much more (Abraham, Dec 1, 2026, 3:53 PM ET: Setup $15); null = none */
  outsideKjExtraCents: integer("outside_kj_extra_cents"),
  taxable: boolean("taxable").notNull().default(true),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CallData = {
  /** Google speech: the stream names the last reply opened (stopped next step if their answer never came). */
  sttOpen?: string[];
  /** New plan 3B item 1g (Dec 2, 2026): menus with a "first time on this screen only" line already played on this call */
  seenScreens?: string[];
  /** Hotline A item 4: the delivery quote found on this call, for this address and day (never looked up twice) */
  quote?: { a: string; d: string; q: { ok: boolean; [k: string]: unknown } };
  /** Stripe keypad card hand-offs on this call (phone pass 2 #3: the per-call limit, like Sola's) */
  stripeHandoffs?: number;
  /** Product being added (between date & quantity prompts) */
  productId?: number;
  /** Pending date awaiting confirmation */
  pendingDate?: string;
  /** Checkout answers */
  name?: string;
  address?: string;
  /** No texts and no email: the email is required for the payment link (Abraham, Nov 15, 2026) */
  emailRequired?: number;
  /** Unfinished cart from the last call: offered once, and the taken items still waiting for their options */
  resumeAsked?: number;
  /** Each item from the last call, checked again: held for the caller (not in the cart) until added by key */
  resumeLines?: { p: number; name: string; qty: number; d: string; holdId: number | null; state: "free" | "taken" | "added" | "done"; pk?: string; span?: number | null }[];
  /** Optional directions for the driver, said after the address (Abraham, Nov 15, 2026) */
  directions?: string;
  email?: string;
  phone?: string;
  /** Value heard but not yet confirmed */
  heard?: string;
  /** What the caller has said so far in a spoken answer (Twilio's partial results), so pound can end the answer and keep it */
  speechPartial?: string;
  retries?: number;
  /** Transactional SMS consent outcome for this call: yes | no | existing | stopped */
  smsConsent?: string;
  /** Order placed on this call (for the promotional question and goodbye) */
  placedOrderId?: number;
  /** Caller pressed # to accept the Terms and Conditions on this call */
  termsAccepted?: boolean;
  /** Main-menu keys pressed on this call, in order (call analytics: which departments callers choose) */
  menuKeys?: string[];
  /** A department or operator was asked for and no one took the call: "closed" (office closed / no one on the list) or "no_answer" */
  missed?: "closed" | "no_answer" | "rejected";
  /** Deep check Nov 29 14:58 V6: the line rung last on this call (RingKey, e.g. "8" schools), named in the missed-call alert */
  ringLine?: string;
  /** A voicemail was left on this call / the missed-call alert went out (once per call) */
  leftMessage?: boolean;
  missedAlerted?: boolean;
  /** The voicemail box the caller was last sent to, by key ("9" = feedback and comments, a message box only) */
  vmEntry?: string;
  /** Call recording (only when the Owner has turned it on): started, and the finished recording */
  recording?: boolean;
  recordingSid?: string;
  recordingUrl?: string | null;
  /** New plan C3: when the call recording was removed under the Owner's keep-days setting */
  recordingRemovedAt?: string;
  /** A24: the call recording typed up by speech-to-text (Admin callTranscriptionOn, Off); removed with the recording */
  recordingText?: string | null;
  recordingTextStatus?: "pending" | "completed" | "failed";
  /** New plan F9/F10: the phone that rings first for this caller (assigned staff or event-day driver); "" = none found */
  ringFirst?: string;
  ringFirstKey?: string;
  /** New plan F12 (RS 10.3): the site questions were asked on this call, and the surface answer */
  siteAsked?: boolean;
  siteSurface?: string;
  /** New plan F6: staff were alerted to call back before a payment link (once a call) */
  staffConfirmAlerted?: boolean;
  /** Key 1 booking: the rental day being shopped for now (date first, then items) */
  day?: string;
  /** Key 1 booking: every held order on this call, one per rental day (paid together with one charge) */
  dayOrderIds?: number[];
  /** Chanukah and Chol Hamoed (Nov 18, 2026): Fridays kept for Mutze Shabbes (picked up Sunday 9:00 AM), and a Friday
   *  whose box 149 still needs its item price (the date came before the item) */
  mutzeDays?: string[];
  /** Thursday to Sunday on the phone (Abraham, Dec 1, 2026, A31 / #16): Thursdays the caller kept to Sunday (picked up Monday) */
  thuSunDays?: string[];
  mutzeAnnounce?: string;
  /** Item 26 (Abraham, Nov 29, 2026): "Please make sure someone is home to receive it." already played on this call */
  someoneHomeSaid?: boolean;
  /** Closed-day offers taken (Nov 20, 2026): the day before -> its pickup (the day after) and the days charged */
  spanDays?: Record<string, { after: string; days: number | null; both?: string }>;
  /** The ocean balls offer already played on this call (once per call, Nov 24, 2026) */
  oceanOffered?: boolean;
  streetMatches?: string[];
  dirMatchId?: number; // the directory household matched by the address entered by hand (Nov 25, 2026)
  callerName?: string;
  unitUnverified?: boolean;
  /** After payment, line 5 sub-menu key 3 (Nov 26, 2026): text first, then the receipt by email */
  confBoth?: number;
  textJoin?: boolean; // box 148 key 1 by a caller who had not opted in (Nov 25, 2026) // key 2 on the unit question: no unit, not in the directory (Nov 25, 2026) // the name the caller gave, kept when a directory household name is used // the street keypad search: the streets found (Nov 24, 2026)
  /** Phone-number lookup (Nov 23, 2026): the number looked up, and the address the caller picked (for the owner alert) */
  dirPhone?: string;
  dirPick?: string;
  /** PH-28: the halls found for key 4 (Directory entry numbers), and the hall picked */
  hallMatches?: number[];
  hallName?: string;
  /** P36: the order the caller check found (another phone or a house number), and the check passed on this call */
  key5OrderId?: number;
  /** P-A (Dec 4, 2026): the caller's orders for the order status, nearest first (found at the first main menu play) */
  orderStatusIds?: number[];
  /** P-B (Dec 4, 2026): the caller pressed the call back key on hold (leaving the queue for the number steps) */
  cbLeaving?: string;
  /** P-B: the last time the call back offer played on hold (it plays again each minute) */
  cbOfferedAt?: number;
  /** P-B: a typed call back number waiting for the read-back */
  cbPhone?: string;
  /** P-B: the saved call back request (staff dashboard list; doneAt once staff called) */
  callbackReq?: { phone: string; at: number; since: number; line: string; doneAt?: number; doneBy?: number | null };
  /** P-C (Dec 4, 2026): the item screen to go back to after the photo text */
  photoBack?: "balloon" | "product";
  /** P-D (Dec 4, 2026): the office was closed when the call came in (the missed-call text's after hours case) */
  closedAtStart?: boolean;
  /** Idea #15: a call from one of the Owner's test numbers with test call mode on (never an order, never a charge). */
  testCall?: boolean;
  /** Idea #5: the caller asked to move an order (request mode). */
  rsReq?: { orderId: number; to: string; at: number };
  /** Idea #6: the caller asked to add an item to an order. */
  addReq?: { orderId: number; at: number };
  idOk?: boolean;
  /** PH-29: the households at the same address and unit the caller is asked to pick from (Directory entry numbers) */
  dirSame?: number[];
  /** The address lookup ran before the name (Nov 23, 2026): the name step then goes straight to the house number */
  lookupDone?: boolean;
  /** The order name came from the directory (no name question) */
  nameFromDirectory?: boolean;
  /** Full voicemail by phone (Nov 23, 2026): the signed-in box and user, the during-message hint, a new password */
  vmMine?: number;
  vmMineUser?: number | null;
  vmHint?: number;
  vmNewPin?: string;
  /** The directory entry's area as printed (Blooming Grove is said before Monroe New York) */
  dirArea?: string;
  /** Welcome back (Nov 23, 2026): the carts this call ended with, still holding items when the caller hung up */
  cartLeft?: number[];
  /** Deep check Dec 2, item 1: the hang-up handling has started (a cart-add step finishing now releases its hold). */
  ending?: boolean;
  /** PH-07 (e): the payment link email was asked again once on this call */
  payEmailRetried?: boolean;
  /** PH-19: the payment link was offered once on an unpaid exit (never twice) */
  unpaidLinkOffered?: boolean;
  /** Failed address tries since the caller last chose how to find the address (Nov 27, 2026) */
  addrFails?: number;
  /** Hotline A item 52: out-of-area answers on this call (the third goes to customer service) */
  outsideTries?: number;
  /** Hold music while staff are rung (Nov 27, 2026): the staff calls ringing now, and the one that took the call */
  staffLegs?: string[];
  staffBridged?: string;
  /** Deep check Nov 28 S9/S10: the caller hung up while waiting in the staff queue (hold music) */
  callerLeftQueue?: boolean;
  /** Hotline A item 19: the caller left the staff queue for any reason (time limit, hang-up): no staff phone rings again */
  staffQueueDone?: boolean;
  /** Deep check Nov 29 T5: a staff member answered and talked with the caller (a ring list's call ended as completed). */
  staffTalked?: boolean;
  /** Deep check Nov 29 08:58 D11: the caller reached a voicemail greeting (with or without items in the cart) */
  vmReached?: boolean;
  /** Staff legs that already ended on this call (deep check 06:00 M42): never counted as ringing again. */
  endedLegs?: string[];
  /** The Shabbes / Yom Tov cut-off saved this call's cart until this time (ISO; Abraham, Nov 26, 2026, 11:51 PM) */
  shabbesSaved?: string;
  /** Closing line (Abraham, Dec 1, 2026, 11:35 PM ET): the days it reserved, until when, and Shabbes or Yom Tov */
  closingLine?: { reason: "Shabbes" | "Yom Tov"; until: string; ids: number[] };
  /** the caller pressed 1 on the closing line: the payment-link steps go on past the cut-off (never a card) */
  closingLink?: number;
  /** New plan 9B item 15: this caller's music wait (place, pieces played, the last queue seconds, when the last between-songs line played). */
  music?: { place: string; n: number; qt: number; lineAt: number };
  /** New plan 9A item 3: wrong keys pressed in a row (the Admin limit ends them). */
  wrongKeys?: number;
  /** New plan 9A item 11: this call's cart was kept held after the hang-up (Admin minutes). */
  keptAfterHangup?: boolean;
  /** Deep check 09:00 P38: the Terms link was already texted on this call (key 1 at the Terms step texts it once) */
  termsTexted?: number;
  /** Box 25 (Nov 22, 2026): the item just added, for "Successfully added to your cart: {Qnt} {item} for {date}." */
  lastAdded?: { name: string; qty: number; date: string; date2?: string };
  /** Keypad typing one key at a time (preview, Nov 22, 2026): committed text, the key being cycled and its presses */
  kt?: { text: string; key?: string; n?: number; star?: boolean };
  /** Key 8 catalog: the number to text, the two parts of the email, and keys typed so far */
  catPhone?: string;
  /** Hotline A item 58: the number / email this call's catalog already went to (never sent twice on one call) */
  catTextSentTo?: string;
  catEmailSentTo?: string;
  /** Shared text steps (boxes 142 to 144): what the number is for, and the order whose payment link it gets */
  txFor?: "cat" | "pay";
  /** Delivery address in steps (Abraham, Nov 17, 2026) */
  street?: string;
  house?: string;
  unit?: string;
  zip?: string;
  town?: string;
  /** The number a payment link is texted to */
  txPhone?: string;
  /** The email steps are for a payment link (not the catalog), and the order */
  emailFor?: "pay" | "receipt";
  /** Deep check Nov 29 14:58 V21: the catalog was reached from the bookings menu (key 8), so star goes back there */
  catalogFromBook?: boolean;
  payOrder?: number;
  catLocal?: string;
  /** The catalog email letters came from speech to text (read back in the Google voice). */
  catStt?: number;
  /** Staff voicemail access: signed in with the voicemail PIN on this call. */
  vmaOk?: number;
  /** Hashed new voicemail password typed once, waiting for the second entry (cleared right after). */
  vmaNewPin?: string;
  catDomain?: string;
  catKeys?: string;
  /** When the caller last pressed a key or said something (Abraham's idle rule inside a booking) */
  lastKeyAt?: number;
  /** Staff pressed 2 on the announcement (Abraham): the caller goes to that extension's voicemail. */
  rejectedAt?: number;
  /** Deep check M18 (Nov 27, 2026): when a staff member pressed 1 and took the call (ring all) */
  acceptedAt?: number;
  /** When the current customer service ring call started (ms), to wait out its full ring time (Nov 25, 2026) */
  ringStart?: number;
  /** New plan (RS 10.2, #26-28): when staff were first rung on this call, every phone rung (label and number), and
   *  who took the call and when (kept for the call log and statistics; acceptedAt is cleared after the call) */
  firstRingAt?: number;
  rang?: { label: string; phone: string; line: string; at: number }[];
  answeredAt?: number;
  answeredBy?: string;
  /** Voicemail review menu: the latest recording on this call, its link, box and menu key */
  vmSid?: string;
  vmUrl?: string;
  vmBox?: number;
  vmKey?: string;
  /** Promo texts by phone (keys only): the mobile number typed in Step 3, waiting for the caller to confirm */
  promoHeard?: string;
};

export const callSessions = pgTable("call_sessions", {
  callSid: text("call_sid").primaryKey(),
  fromNumber: text("from_number"),
  orderId: integer("order_id").references(() => orders.id),
  data: jsonb("data").$type<CallData>().notNull().default({}),
  /** in_progress | completed */
  status: text("status").notNull().default("in_progress"),
  /** browsing | carted | checked_out | dropped | forwarded */
  outcome: text("outcome").notNull().default("browsing"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

/**
 * The caller's full journey (Abraham S): one row per thing that happened on a hotline call, in order.
 * kind: step (a menu or question the caller reached, with the key pressed / words said) | category_heard |
 * item_heard | item_details | item_added | date_asked | date_closed | date_unclear | unavailable | typed | said |
 * booking_finished | hung_up. Card numbers and security codes are never taken on a call; any long digit run is
 * removed before saving as a safeguard.
 */
export const callEvents = pgTable(
  "call_events",
  {
    id: serial("id").primaryKey(),
    callSid: text("call_sid").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    step: text("step"),
    kind: text("kind").notNull(),
    label: text("label").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index("call_events_call_idx").on(t.callSid, t.id), index("call_events_kind_idx").on(t.kind, t.at)],
);

export const loginCodes = pgTable("login_codes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  channel: text("channel").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminSessions = pgTable("admin_sessions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  method: text("method"),
  tokenHash: text("token_hash").notNull().unique(),
  userAgent: text("user_agent"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** New plan WF-13-8: "verify" or "setup" while the sign-in still needs its second step; null = fully signed in. */
  twoStepState: text("two_step_state"),
});

/* ------------------------------------------------------------- staff & permissions */

export const ROLES = ["owner", "secretary", "delivery"] as const;
export type Role = (typeof ROLES)[number];

export const adminUsers = pgTable("admin_users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  /** Optional sign-in name (Abraham, Nov 14, 2026): staff sign in with their username, phone number or email. */
  username: text("username"),
  /** Admin sign-in with Google (Abraham, Nov 16, 2026): only this Google account can sign in as this person. */
  googleEmail: text("google_email"),
  /** O3: when this staff member last used Admin (only while staffLastActiveOn is on; at most one write per 5 minutes). */
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  role: text("role").$type<Role>().notNull(),
  active: boolean("active").notNull().default(true),
  passwordHash: text("password_hash"),
  passwordSetAt: timestamp("password_set_at", { withTimezone: true }),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** The role the Owner chose for this person (Admin > Staff > Roles); empty = the preset of their kind. */
  roleId: integer("role_id"),
  /** The person's PIN (kept as a hash), set by the Owner. */
  pinHash: text("pin_hash"),
  /** New plan WF-13-6: the moment this account's access ends (only while supportAccessOn is on); null = no end. */
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  /** New plan WF-13-8: the authenticator-app secret (sealed), when it was turned on, and the recovery code hashes. */
  totpSecret: text("totp_secret"),
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  totpRecoveryHashes: jsonb("totp_recovery_hashes").$type<string[]>(),
}, (t) => [uniqueIndex("admin_users_username_idx").on(sql`lower(${t.username})`), uniqueIndex("admin_users_google_email_idx").on(sql`lower(${t.googleEmail})`)]);

/** Staff roles (Abraham, Dec 1, 2026): any name; perms = the sections and actions ticked. preset = secretary/delivery. */
export const staffRoles = pgTable("staff_roles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  perms: text("perms").array().notNull().default(sql`'{}'::text[]`),
  preset: text("preset").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userPermissionOverrides = pgTable(
  "user_permission_overrides",
  {
    userId: integer("user_id").notNull().references(() => adminUsers.id),
    permission: text("permission").notNull(),
    allowed: boolean("allowed").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.permission] })],
);

/** Books deep check B-19 (Dec 3, 2026): "only once" claims (double presses, one auto-reply per sender); may be cleaned. */
export const actionClaims = pgTable(
  "action_claims",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("action_claims_key_idx").on(t.key, t.expiresAt)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt), index("audit_entity_idx").on(t.entityType, t.entityId)],
);

/* ------------------------------------------------------------- messaging */

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    direction: text("direction").$type<"in" | "out">().notNull(),
    fromNumber: text("from_number"),
    toNumber: text("to_number"),
    /** The customer's number (other party), for threading. */
    contactPhone: text("contact_phone").notNull(),
    body: text("body").notNull().default(""),
    mediaUrls: jsonb("media_urls").$type<string[]>().notNull().default([]),
    /** transactional | marketing | system | inbound */
    kind: text("kind").notNull().default("transactional"),
    /** e.g. booking_confirmation, payment_link, delivery_completed, staff_reply, keyword_stop */
    event: text("event"),
    twilioSid: text("twilio_sid").unique(),
    status: text("status").notNull().default("queued"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    customerId: integer("customer_id").references(() => customers.id),
    orderId: integer("order_id").references(() => orders.id),
    callSid: text("call_sid"),
    userId: integer("user_id"),
    templateId: integer("template_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Held promotional text (blocked by quiet hours): earliest time it may be sent. Consent is rechecked then. */
    sendAfter: timestamp("send_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_contact_idx").on(t.contactPhone, t.createdAt), index("messages_customer_idx").on(t.customerId), index("messages_held_idx").on(t.status, t.sendAfter)],
);

/** Text auto-replies (Abraham, Nov 30, 2026, 12:33 / 12:34 / 12:38 AM ET): the Owner's keyword replies (Admin). */
export const smsAutoReplies = pgTable("sms_auto_replies", {
  id: serial("id").primaryKey(),
  /** One or more keywords, comma separated ("CATALOG, PRICES") */
  keywords: text("keywords").notNull(),
  reply: text("reply").notNull().default(""),
  /** An attached file (message_files), sent by MMS or as a link */
  fileId: integer("file_id"),
  enabled: boolean("enabled").notNull().default(true),
  /** Sends the catalog (its words and pictures) instead of / as the reply */
  isCatalog: boolean("is_catalog").notNull().default(false),
  /** "Do not send again to the same number for" (null = the Admin default: 30 days, the catalog 7 days) */
  repeatAmount: integer("repeat_amount"),
  repeatUnit: text("repeat_unit").$type<"minutes" | "hours" | "days">().notNull().default("days"),
  /** "Only answer if the customer already texted" this reply's keyword, "within" the window below */
  afterReplyId: integer("after_reply_id"),
  afterAmount: integer("after_amount").notNull().default(1),
  afterUnit: text("after_unit").$type<"minutes" | "hours" | "days">().notNull().default("hours"),
  /** Automatic Replies (Nov 30, 2026): "sms" (texts to the hotline) or "email" (emails to info@) */
  channel: text("channel").$type<"sms" | "email">().notNull().default("sms"),
  /** Email only: "subject" = the subject contains a keyword; "any" = every email */
  emailMatch: text("email_match").$type<"subject" | "any">().notNull().default("subject"),
  /** Email only: the reply's subject (empty = "Re: " and the customer's subject) */
  emailSubject: text("email_subject").notNull().default(""),
  /** "always", "closed" (only while we are closed, Shabbos and Yom Tov included) or "shabbos" (Shabbos and Yom Tov only) */
  activeHours: text("active_hours").$type<"always" | "closed" | "shabbos">().notNull().default("always"),
  /** The exact words the Owner approved by switching it On; new or changed words wait (Off) until he does */
  approvedText: text("approved_text"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: integer("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by"),
});

export const smsConsents = pgTable(
  "sms_consents",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").references(() => customers.id),
    phone: text("phone").notNull(),
    /** transactional | marketing */
    scope: text("scope").notNull(),
    /** opt_in | opt_out | declined */
    action: text("action").notNull(),
    /** phone | pos | staff | keyword | web */
    source: text("source").notNull(),
    /** How the answer was given: keypad | speech | keyword | checkbox | staff */
    method: text("method"),
    /** Exact consent language presented (spoken or shown) */
    wording: text("wording"),
    /** Version id of that language: a dated default, or custom-<hash> when edited in admin */
    wordingVersion: text("wording_version"),
    /** What the person did: the key pressed, or the speech transcript */
    response: text("response"),
    /** Twilio speech-recognition confidence (0-1) for spoken answers */
    speechConfidence: real("speech_confidence"),
    /** Caller ID of the call the consent was given on (may differ from `phone`) */
    callerPhone: text("caller_phone"),
    orderId: integer("order_id"),
    /** Website sign-ups: request IP, browser user agent and the page the form was on */
    ip: text("ip"),
    userAgent: text("user_agent"),
    pageUrl: text("page_url"),
    /** Staff-recorded consent: staff confirmed they read the entire approved disclosure first */
    disclosureRead: boolean("disclosure_read"),
    /** Corrections never edit the original: they are new rows pointing at the row they correct */
    correctsConsentId: integer("corrects_consent_id"),
    correctionReason: text("correction_reason"),
    /** Re-enrollment: the opt-out row this new, separate consent follows (null for a first enrollment) */
    reenrollsAfterId: integer("reenrolls_after_id"),
    keyword: text("keyword"),
    callSid: text("call_sid"),
    userId: integer("user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Append-only (permanent compliance record): a DB trigger in migration 0004 rejects UPDATE and DELETE.
  (t) => [index("sms_consents_phone_idx").on(t.phone), index("sms_consents_phone_scope_idx").on(t.phone, t.scope, t.createdAt), index("sms_consents_corrects_idx").on(t.correctsConsentId)],
);

/* ------------------------------------------------------------- settings & prompts */

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by"),
});

/**
 * Music the Owner uploads (Abraham, Nov 17, 2026). Each song is kept as short phone-quality pieces (8 kHz WAV, a few
 * seconds each) in R2, so the music can play like a radio (see src/lib/music.ts).
 */
export const musicTracks = pgTable("music_tracks", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  pieces: integer("pieces").notNull().default(0),
  pieceSeconds: integer("piece_seconds").notNull().default(8),
  durationSec: integer("duration_sec").notNull().default(0),
  complete: boolean("complete").notNull().default(false),
  /** The Owner's original file (Nov 18, 2026), in R2 as music/<id>/original/<n>, 3 MB pieces */
  originalName: text("original_name"),
  originalType: text("original_type"),
  originalBytes: integer("original_bytes").notNull().default(0),
  originalPieces: integer("original_pieces").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  trashedAt: timestamp("trashed_at", { withTimezone: true }),
});

/** Where each place's music is now: the song in its list, the piece, and when that piece started. */
export const musicRadio = pgTable("music_radio", {
  place: text("place").primaryKey(),
  trackPos: integer("track_pos").notNull().default(0),
  piece: integer("piece").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Addresses that unsubscribed from promotional emails (booking and payment emails still go out). */
export const emailUnsubscribes = pgTable("email_unsubscribes", {
  email: text("email").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const voicePrompts = pgTable("voice_prompts", {
  key: text("key").primaryKey(),
  text: text("text"),
  audioUrl: text("audio_url"),
  /** The uploaded recording that plays now (Abraham, Phone Recordings); null = the Google voice. */
  recordingId: integer("recording_id"),
  /** A combined (whole-menu) recording: the fingerprint of its lines when it was put on the line (Hark's review 2,
   *  item 1). If the lines change later (words or recordings), the separate lines play instead. */
  lineSet: text("line_set"),
  /** Owner's OK for a line marked "Waiting for approval" (until then it never plays). */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: integer("approved_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by"),
});

export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type AdminUser = typeof adminUsers.$inferSelect;
export type Message = typeof messages.$inferSelect;

/* ------------------------------------------------------------- rental terms acceptance */

/**
 * Evidence that a customer accepted the rental terms (NY electronic records and signatures): the exact terms
 * text and version shown, when, how, and on which order/phone. Append-only (DB trigger in migration 0008).
 */
export const termsAcceptances = pgTable(
  "terms_acceptances",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").references(() => orders.id).notNull(),
    customerId: integer("customer_id").references(() => customers.id),
    phone: text("phone"),
    termsVersion: text("terms_version").notNull(),
    /** sha256 of termsText, so the exact wording can be proven */
    termsHash: text("terms_hash").notNull(),
    termsText: text("terms_text").notNull(),
    /** web_checkbox (accept page before payment) | staff_read (read to the customer by staff) */
    method: text("method").notNull(),
    /** The words the customer acted on, e.g. the checkbox label */
    acceptanceStatement: text("acceptance_statement").notNull(),
    amountCents: integer("amount_cents"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    pageUrl: text("page_url"),
    userId: integer("user_id"),
    /** Phone acceptances: the number the call came from (caller ID) and the Twilio call id */
    callerPhone: text("caller_phone"),
    callSid: text("call_sid"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("terms_acceptances_order_idx").on(t.orderId, t.acceptedAt)],
);

/* ------------------------------------------------------------- START -> YES re-enrollment */

/**
 * A customer who opted out (STOP) texts START: we create one pending confirmation (24 hours) and ask them to reply
 * YES. Only YES to an active pending confirmation restores order/service consent. STOP cancels it. Never deleted.
 */
export const smsReenrollRequests = pgTable(
  "sms_reenroll_requests",
  {
    id: serial("id").primaryKey(),
    phone: text("phone").notNull(),
    customerId: integer("customer_id").references(() => customers.id),
    /** "transactional" (START -> YES; START never restores promotions) or "marketing" (SMS Terms v2 promotional confirmation -> YES) */
    scope: text("scope").notNull().default("transactional"),
    /** pending | confirmed | expired | canceled */
    status: text("status").notNull().default("pending"),
    /** The exact START confirmation text sent to the customer */
    promptText: text("prompt_text").notNull(),
    startMessage: text("start_message"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** e.g. "stop", "expired", or the consent row id that confirmed it */
    resolution: text("resolution"),
    confirmConsentId: integer("confirm_consent_id"),
  },
  (t) => [index("sms_reenroll_phone_idx").on(t.phone, t.status), uniqueIndex("sms_reenroll_one_pending").on(t.phone).where(sql`${t.status} = 'pending'`)],
);

/** A stored copy of every Terms and Conditions version customers can accept (append-only; migration 0011). */
export const termsVersions = pgTable("terms_versions", {
  version: text("version").primaryKey(),
  /** Effective date as shown on /terms, or "draft" while the Terms are preview-only */
  effectiveDate: text("effective_date").notNull(),
  text: text("text").notNull(),
  textHash: text("text_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Voicemail boxes (migration 0012). One Main box is used by the hotline (option 0 when no one answers or the
 * office is closed); more boxes (per extension) can be added later. Notification recipients are per box.
 */
export const voicemailBoxes = pgTable("voicemail_boxes", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  isMain: boolean("is_main").notNull().default(false),
  /** The main-menu key this box belongs to (2, 4, 5, 6, 8); null for the Main box and older boxes */
  extensionKey: text("extension_key").unique(),
  /** Spoken before the beep (text to speech). Empty = the default prompt from the prompts catalog. */
  greetingText: text("greeting_text"),
  /** Off by default: Twilio charges extra per minute for transcription (Abraham approves before turning on). */
  transcribe: boolean("transcribe").notNull().default(false),
  maxLengthSec: integer("max_length_sec").notNull().default(120),
  enabled: boolean("enabled").notNull().default(true),
  /** E.164 numbers texted for each new message */
  notifySms: text("notify_sms").array().notNull().default(sql`'{}'::text[]`),
  notifyEmail: text("notify_email").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Full voicemail by phone (Abraham, Nov 23, 2026): a personal box belongs to one staff user (Owner, Secretary) */
  ownerUserId: integer("owner_user_id").unique(),
  /** The number entered on the phone when caller ID does not pick the box */
  boxNumber: text("box_number").unique(),
  /** bcrypt of the box password; null = the default 1234 */
  pinHash: text("pin_hash"),
  wrongTries: integer("wrong_tries").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  /** Personal greeting and recorded name (R2 keys); null = the standard greeting / the typed name */
  greetingKey: text("greeting_key"),
  nameKey: text("name_key"),
  alertsOn: boolean("alerts_on").notNull().default(true),
});

/** One caller message. Audio stays in Twilio and is played through a signed-in admin route (no public link). */
export const voicemails = pgTable(
  "voicemails",
  {
    id: serial("id").primaryKey(),
    boxId: integer("box_id").notNull().references(() => voicemailBoxes.id),
    callSid: text("call_sid"),
    fromNumber: text("from_number"),
    recordingSid: text("recording_sid").notNull().unique(),
    recordingUrl: text("recording_url").notNull(),
    durationSec: integer("duration_sec").notNull().default(0),
    transcription: text("transcription"),
    /** pending | completed | failed | off */
    transcriptionStatus: text("transcription_status").notNull().default("pending"),
    urgent: boolean("urgent").notNull().default(false),
    heardAt: timestamp("heard_at", { withTimezone: true }),
    heardBy: integer("heard_by").references(() => adminUsers.id),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    /** Hidden from the list (Delete). The recording is kept (Abraham, Nov 13, 2026). */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** Deleted for good by the Owner: the Twilio recording was removed. */
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    /**
     * recording (call still on) | reviewing (caller pressed #, deciding) | submitted | replaced (caller re-recorded).
     * Only submitted messages show in Admin and send alerts.
     */
    state: text("state").notNull().default("submitted"),
    /** Twilio says the audio file is ready (the recording status callback arrived) */
    ready: boolean("ready").notNull().default(true),
    /** Shown in the alert, e.g. the caller hung up without confirming */
    note: text("note"),
    /** Voicemail by phone (Nov 23, 2026): saved (pressed 9), the 5-second pieces in R2, and messages from inside */
    savedAt: timestamp("saved_at", { withTimezone: true }),
    pieces: integer("pieces"),
    fromBoxId: integer("from_box_id"),
    /** A forwarded copy plays this message's audio */
    audioOf: integer("audio_of"),
    /** A recorded note played before a forwarded message (R2 key) */
    noteKey: text("note_key"),
    /** Box 34 delivery instructions (Nov 25, 2026): the booking this message belongs to */
    orderId: integer("order_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("voicemails_box_idx").on(t.boxId, t.createdAt), index("voicemails_order_idx").on(t.orderId)],
);

/* ---------------- Bookkeeping (Abraham T): Owner only. Nothing is ever deleted; corrections are new entries. ---------------- */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * The money ledger. Money in: income, deposit, cancellation_fee. Money out: expense, refund, processor_fee, contractor.
 * Income from paid bookings is written automatically (source "auto") with its split into rental, delivery, tax and tip.
 * A correction is a new row pointing at the original (correctsId) with the opposite amounts; rows are never edited.
 */
export const bookEntries = pgTable(
  "book_entries",
  {
    id: serial("id").primaryKey(),
    entryDate: date("entry_date", { mode: "string" }).notNull(),
    kind: text("kind").notNull(),
    category: text("category"),
    amountCents: integer("amount_cents").notNull(),
    rentalCents: integer("rental_cents").notNull().default(0),
    deliveryCents: integer("delivery_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    tipCents: integer("tip_cents").notNull().default(0),
    /** The part of a booking payment that paid for custom-amount services (Nov 26, 2026) */
    servicesCents: integer("services_cents").notNull().default(0),
    /** cash | check | zelle | card | sola | bank | other */
    method: text("method"),
    checkNo: text("check_no"),
    /** Vendor, customer, school or person paid */
    party: text("party"),
    orderId: integer("order_id"),
    invoiceId: integer("invoice_id"),
    billId: integer("bill_id"),
    productId: integer("product_id"),
    /** Staff/contractor payments: who (for 1099 totals) */
    personName: text("person_name"),
    county: text("county"),
    taxExempt: boolean("tax_exempt").notNull().default(false),
    /** For Sola payments: the payment reference, so fees and bank deposits can be matched */
    ref: text("ref"),
    notes: text("notes"),
    fileId: integer("file_id"),
    /** Task Manager project this expense belongs to (Abraham DD) */
    projectId: integer("project_id"),
    /** Books deep check B-31: the sales tax return a "Sales tax" payment is for, like "Mar - May 2027" */
    taxPeriod: text("tax_period"),
    /** Q18 (Dec 3, 2026): the business location this money is for (Books Options "Locations"); empty = the one location */
    location: text("location"),
    /** auto | manual */
    source: text("source").notNull().default("manual"),
    correctsId: integer("corrects_id"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("book_entries_date_idx").on(t.entryDate), index("book_entries_order_idx").on(t.orderId), index("book_entries_kind_idx").on(t.kind, t.entryDate),
    // O-18 (Dec 2, 2026): migration 0121; the unique one is made only when no payment is booked twice already
    index("book_entries_ref_idx").on(t.ref),
    uniqueIndex("book_entries_auto_payment_once").on(t.orderId, t.ref).where(sql`${t.source} = 'auto' AND ${t.kind} = 'income' AND ${t.ref} IS NOT NULL`),
  ],
);

export const bookCategories = pgTable("book_categories", {
  id: serial("id").primaryKey(),
  /** expense | income */
  kind: text("kind").notNull().default("expense"),
  name: text("name").notNull().unique(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

/** Invoices for schools and institutions (often paid by check). Payments are income entries with invoiceId. */
export const bookInvoices = pgTable("book_invoices", {
  id: serial("id").primaryKey(),
  /** Deep check W-04: raised by "Make a New Customer Link"; links made before stop working (0 = today's link) */
  linkVersion: integer("link_version").notNull().default(0),
  customerName: text("customer_name").notNull(),
  customerId: integer("customer_id"),
  orderId: integer("order_id"),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  amountCents: integer("amount_cents").notNull(),
  taxExempt: boolean("tax_exempt").notNull().default(false),
  exemptCertNo: text("exempt_cert_no"),
  exemptFileId: integer("exempt_file_id"),
  notes: text("notes"),
  /** draft | open (sent / issued) | void (never deleted). Paid, partly paid and overdue are worked out from payments. */
  status: text("status").notNull().default("open"),
  /** Bookkeeping spec 3.1: INV-1001, Q-1001 (quote), CN-1001 (credit note). Older invoices show their id. */
  number: text("number").unique(),
  /** invoice | quote | credit_note */
  kind: text("kind").notNull().default("invoice"),
  customerEmail: text("customer_email"),
  customerPhone: text("customer_phone"),
  billingAddress: text("billing_address"),
  subtotalCents: integer("subtotal_cents"),
  discountCents: integer("discount_cents").notNull().default(0),
  /** Tax entered or copied from the booking; never calculated by guesswork (accountant rules) */
  taxCents: integer("tax_cents").notNull().default(0),
  depositRequiredCents: integer("deposit_required_cents").notNull().default(0),
  /** Payment terms in days (due date = issue date + terms) */
  termsDays: integer("terms_days"),
  /** disputed | written_off | refunded (set by the Owner; otherwise worked out from payments and dates) */
  manualStatus: text("manual_status"),
  /** A credit note applies to this invoice; a quote turned into this invoice */
  relatedInvoiceId: integer("related_invoice_id"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookInvoiceLines = pgTable(
  "book_invoice_lines",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id").notNull(),
    description: text("description").notNull(),
    qty: integer("qty").notNull().default(1),
    unitCents: integer("unit_cents").notNull(),
    lineCents: integer("line_cents").notNull(),
    productId: integer("product_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    /** The line's sub-line under its name: its date ("Mon, Nov 30, 2026") or "{date} – Second day (50% off)" */
    detail: text("detail"),
    /** item | second_day | delivery | null (older lines, and lines typed by hand) */
    lineKind: text("line_kind"),
  },
  (t) => [index("book_invoice_lines_inv_idx").on(t.invoiceId)],
);

/** Bills the business owes. Payments are expense entries with billId. */
export const bookBills = pgTable("book_bills", {
  id: serial("id").primaryKey(),
  vendor: text("vendor").notNull(),
  category: text("category"),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  amountCents: integer("amount_cents").notNull(),
  notes: text("notes"),
  fileId: integer("file_id"),
  /** open | void */
  status: text("status").notNull().default("open"),
  recurringId: integer("recurring_id"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Recurring expenses and subscriptions: each due date creates a bill (or the Owner records it). */
export const bookRecurring = pgTable("book_recurring", {
  id: serial("id").primaryKey(),
  vendor: text("vendor").notNull(),
  category: text("category"),
  amountCents: integer("amount_cents").notNull(),
  method: text("method"),
  /** weekly | monthly | quarterly | yearly */
  frequency: text("frequency").notNull().default("monthly"),
  nextDate: date("next_date", { mode: "string" }).notNull(),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Bank or card statement lines (CSV upload), matched to ledger entries or bookings. */
export const bookBankLines = pgTable(
  "book_bank_lines",
  {
    id: serial("id").primaryKey(),
    /** bank | card */
    account: text("account").notNull().default("bank"),
    importName: text("import_name"),
    lineDate: date("line_date", { mode: "string" }).notNull(),
    description: text("description").notNull(),
    /** + money in, - money out */
    amountCents: integer("amount_cents").notNull(),
    /** unmatched | matched | ignored */
    status: text("status").notNull().default("unmatched"),
    matchedEntryIds: jsonb("matched_entry_ids").$type<number[]>().notNull().default([]),
    matchNote: text("match_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("book_bank_date_idx").on(t.lineDate)],
);

/**
 * Books Spec (Dec 3, 2026), 4.3: a completed bank or card statement reconciliation, kept for good (a snapshot of its
 * lines). Reopening needs the Owner and a reason; the snapshot stays. status: completed | reopened.
 */
export const bookReconciliations = pgTable("book_reconciliations", {
  id: serial("id").primaryKey(),
  account: text("account").notNull().default("bank"),
  periodFrom: date("period_from", { mode: "string" }).notNull(),
  statementDate: date("statement_date", { mode: "string" }).notNull(),
  beginningCents: integer("beginning_cents").notNull(),
  endingCents: integer("ending_cents").notNull(),
  linesCents: integer("lines_cents").notNull(),
  differenceCents: integer("difference_cents").notNull(),
  adjustmentCents: integer("adjustment_cents").notNull().default(0),
  adjustmentNote: text("adjustment_note"),
  snapshot: jsonb("snapshot").$type<{ lines: { id: number; date: string; description: string; cents: number; status: string }[]; uncleared: { id: number; date: string; kind: string; cents: number; method: string | null }[] }>().notNull(),
  statementFileId: integer("statement_file_id"),
  status: text("status").notNull().default("completed"),
  completedBy: integer("completed_by"),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  reopenedBy: integer("reopened_by"),
  reopenedAt: timestamp("reopened_at", { withTimezone: true }),
  reopenReason: text("reopen_reason"),
});

/** Equipment purchases (rental items), for profit per item and the depreciation list. */
export const bookEquipment = pgTable("book_equipment", {
  id: serial("id").primaryKey(),
  productId: integer("product_id"),
  name: text("name").notNull(),
  purchaseDate: date("purchase_date", { mode: "string" }).notNull(),
  costCents: integer("cost_cents").notNull(),
  qty: integer("qty").notNull().default(1),
  /** Straight-line years for the accountant's list (the accountant decides the actual tax method) */
  lifeYears: integer("life_years").notNull().default(5),
  notes: text("notes"),
  /** Books deep check B-44: sold or thrown away (date, amount received, note); depreciation stops that month */
  disposedOn: date("disposed_on", { mode: "string" }),
  disposedCents: integer("disposed_cents"),
  disposalNote: text("disposal_note"),
  /** Books Spec P4-1, P4-19 (migration 0137): details; in-service date and salvage are used only with Books Options
   *  "Equipment Details" (the accountant's OK) */
  assetTag: text("asset_tag"),
  category: text("category"),
  serial: text("serial"),
  condition: text("condition"),
  location: text("location"),
  inServiceDate: date("in_service_date", { mode: "string" }),
  salvageCents: integer("salvage_cents"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookMileage = pgTable("book_mileage", {
  id: serial("id").primaryKey(),
  tripDate: date("trip_date", { mode: "string" }).notNull(),
  vehicle: text("vehicle"),
  driver: text("driver"),
  /** Miles in tenths (123 = 12.3 miles) */
  milesTenths: integer("miles_tenths").notNull(),
  purpose: text("purpose"),
  orderId: integer("order_id"),
  notes: text("notes"),
  correctsId: integer("corrects_id"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A locked month (YYYY-MM): no entries dated in it can be added. */
export const bookLocks = pgTable("book_locks", {
  month: text("month").primaryKey(),
  lockedBy: integer("locked_by"),
  lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
  /** locked | reopened (only the Owner reopens, with a reason; every change is in the audit log) */
  status: text("status").notNull().default("locked"),
  reopenedBy: integer("reopened_by"),
  reopenedAt: timestamp("reopened_at", { withTimezone: true }),
  reopenReason: text("reopen_reason"),
});

/** Receipts and tax-exempt certificates, stored privately in the database (Owner-only download). */
export const bookFiles = pgTable("book_files", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  data: bytea("data").notNull(),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------- Task Manager (Abraham CC, DD) ---------------- */

/** A job for staff. A subtask has parentId. Deadline = dueDate (+ optional dueTime "HH:MM"). */
export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    notes: text("notes"),
    dueDate: date("due_date", { mode: "string" }),
    dueTime: text("due_time"),
    /** low | normal | high */
    priority: text("priority").notNull().default("normal"),
    /** todo | in_progress | done */
    status: text("status").notNull().default("todo"),
    assignedTo: integer("assigned_to"),
    orderId: integer("order_id"),
    projectId: integer("project_id"),
    parentId: integer("parent_id"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [index("tasks_assigned_idx").on(t.assignedTo, t.status), index("tasks_due_idx").on(t.dueDate), index("tasks_parent_idx").on(t.parentId), index("tasks_project_idx").on(t.projectId)],
);

/** A group of tasks (an event or a booking), with its own profitability. */
export const taskProjects = pgTable("task_projects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  notes: text("notes"),
  /** Bookings whose income counts toward this project */
  orderIds: jsonb("order_ids").$type<number[]>().notNull().default([]),
  /** open | closed */
  status: text("status").notNull().default("open"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Hourly rate per staff member (Owner only sets and sees it). */
export const staffRates = pgTable("staff_rates", {
  userId: integer("user_id").primaryKey(),
  hourlyCents: integer("hourly_cents").notNull(),
  updatedBy: integer("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Time worked on a task: a running timer (endedAt null) or entered hours. The rate is copied at the time it's logged. */
export const timeLogs = pgTable(
  "time_logs",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").notNull(),
    userId: integer("user_id"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    minutes: integer("minutes"),
    rateCents: integer("rate_cents").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("time_logs_task_idx").on(t.taskId), index("time_logs_user_idx").on(t.userId)],
);

/* ---------------- General ledger (Bookkeeping spec step 1): double entry, accountant-approved chart ---------------- */

/** Chart of accounts. Entered or approved by the accountant; nothing is pre-filled. */
export const glAccounts = pgTable("gl_accounts", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  /** asset | liability | equity | income | cogs | expense | other_income | other_expense */
  type: text("type").notNull(),
  parentId: integer("parent_id"),
  active: boolean("active").notNull().default(true),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A journal entry: draft -> pending approval -> posted (-> reversed by a new entry). Never deleted. */
export const journalEntries = pgTable(
  "journal_entries",
  {
    id: serial("id").primaryKey(),
    entryDate: date("entry_date", { mode: "string" }).notNull(),
    memo: text("memo").notNull(),
    /** manual | books (posted from a Bookkeeping entry) | reversal */
    source: text("source").notNull().default("manual"),
    /** e.g. "book_entry:123", unique per source so nothing posts twice */
    sourceRef: text("source_ref").unique(),
    /** draft | pending | posted | reversed */
    status: text("status").notNull().default("draft"),
    totalCents: integer("total_cents").notNull().default(0),
    preparedBy: integer("prepared_by"),
    approvedBy: integer("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    reversesId: integer("reverses_id"),
    fileId: integer("file_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("journal_entries_date_idx").on(t.entryDate)],
);

export const journalLines = pgTable(
  "journal_lines",
  {
    id: serial("id").primaryKey(),
    entryId: integer("entry_id").notNull(),
    accountId: integer("account_id").notNull(),
    debitCents: integer("debit_cents").notNull().default(0),
    creditCents: integer("credit_cents").notNull().default(0),
    memo: text("memo"),
    projectId: integer("project_id"),
  },
  (t) => [index("journal_lines_entry_idx").on(t.entryId), index("journal_lines_account_idx").on(t.accountId)],
);

/** Seasonal promo campaigns (Abraham, Nov 9, 2026): the Owner approves the wording; Owner or Secretary sends to eligible customers only. */
export const smsCampaigns = pgTable("sms_campaigns", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  /** draft | approved | sent | canceled */
  status: text("status").notNull().default("draft"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approvedBy: integer("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  sentBy: integer("sent_by"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  eligibleCount: integer("eligible_count"),
  sentCount: integer("sent_count"),
  heldCount: integer("held_count"),
  skippedCount: integer("skipped_count"),
  /** Up to two promo_pictures ids (sent as MMS); empty = plain SMS */
  pictureIds: jsonb("picture_ids").$type<number[]>().notNull().default([]),
  /** Add the Rentals page link to the end of the offer */
  rentalsLink: boolean("rentals_link").notNull().default(false),
});

/** Promo pictures: the phone-ready JPG (about 1080 px wide, at most about 500 KB) and the full-size original in chunks. */
export const promoPictures = pgTable("promo_pictures", {
  id: serial("id").primaryKey(),
  /** Unguessable id in the public picture link Twilio fetches */
  token: text("token").notNull().unique(),
  /** upload | catalog */
  source: text("source").notNull(),
  productId: integer("product_id"),
  fileName: text("file_name"),
  jpg: bytea("jpg").notNull(),
  jpgBytes: integer("jpg_bytes").notNull(),
  width: integer("width"),
  height: integer("height"),
  originalType: text("original_type"),
  originalBytes: integer("original_bytes"),
  originalComplete: boolean("original_complete").notNull().default(false),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const promoPictureChunks = pgTable("promo_picture_chunks", {
  pictureId: integer("picture_id").notNull().references(() => promoPictures.id),
  idx: integer("idx").notNull(),
  data: bytea("data").notNull(),
}, (t) => [primaryKey({ columns: [t.pictureId, t.idx] })]);

/** One row per customer per campaign (never twice). */
export const smsCampaignSends = pgTable("sms_campaign_sends", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => smsCampaigns.id),
  customerId: integer("customer_id").notNull(),
  phone: text("phone").notNull(),
  messageId: integer("message_id"),
  /** sent | held | skipped */
  status: text("status").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("sms_campaign_sends_once").on(t.campaignId, t.customerId)]);

/** Abraham's catalog PDF (Phone Menu v3, section 9): one current file, replaced in Admin; old files kept. */
export const catalogFiles = pgTable("catalog_files", {
  id: serial("id").primaryKey(),
  fileName: text("file_name").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  complete: boolean("complete").notNull().default(false),
  current: boolean("current").notNull().default(false),
  uploadedBy: integer("uploaded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const catalogFileChunks = pgTable(
  "catalog_file_chunks",
  {
    fileId: integer("file_id").notNull().references(() => catalogFiles.id),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fileId, t.idx] })],
);

/** Emails to info@ asking for the catalog (subject "Catalog"): who, when, and whether a reply went out. */
export const catalogEmailRequests = pgTable("catalog_email_requests", {
  id: serial("id").primaryKey(),
  sender: text("sender").notNull(),
  subject: text("subject"),
  replied: boolean("replied").notNull().default(false),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Phone line recordings (Abraham, Phone Recordings): uploads (MP3/WAV) and Google voice recordings. Never deleted. */
export const promptRecordings = pgTable("prompt_recordings", {
  id: serial("id").primaryKey(),
  promptKey: text("prompt_key").notNull(),
  /** "upload" | "google" */
  source: text("source").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  /** The wording at the time (for Google recordings: the exact text spoken). */
  wording: text("wording"),
  complete: boolean("complete").notNull().default(false),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("prompt_recordings_key_idx").on(t.promptKey)]);

export const promptRecordingChunks = pgTable(
  "prompt_recording_chunks",
  {
    recordingId: integer("recording_id").notNull().references(() => promptRecordings.id),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.recordingId, t.idx] })],
);

/**
 * Recording Studio (Abraham, Dec 4, 2026; switch recordingStudio, Off): every file the studio saves. A file is never
 * changed after it is saved; an edit is a new row whose parent is the file it came from (the version history: who,
 * when and what changed). Deleting only hides a file (deleted_at) and is refused while a live line plays it.
 */
export const studioFiles = pgTable("studio_files", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** "upload" | "studio" | "slot" (copied from a line's recording) | "tts" | "mic" | "music" */
  source: text("source").notNull(),
  /** the file this one was made from (version history) */
  parentId: integer("parent_id"),
  /** the phone line recording this file was saved into (Save to Slot), or copied from */
  recordingId: integer("recording_id"),
  slotKey: text("slot_key"),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  seconds: real("seconds"),
  voice: text("voice"),
  speedPercent: integer("speed_percent"),
  /** Make from Text: the exact words spoken, kept with the clip */
  text: text("text"),
  /** "draft" until Abraham confirms the words (Make from Text) */
  textStatus: text("text_status"),
  /** what changed, from the editor's steps ("Cut 1.2 s, Speed 95%") */
  note: text("note"),
  complete: boolean("complete").notNull().default(false),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by"),
}, (t) => [index("studio_files_parent_idx").on(t.parentId), index("studio_files_slot_idx").on(t.slotKey)]);

export const studioFileChunks = pgTable(
  "studio_file_chunks",
  {
    fileId: integer("file_id").notNull().references(() => studioFiles.id),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fileId, t.idx] })],
);

/** Recording Studio: each time a studio file was saved into a slot (the line recording it became). */
export const studioSlotSaves = pgTable("studio_slot_saves", {
  id: serial("id").primaryKey(),
  fileId: integer("file_id").notNull().references(() => studioFiles.id),
  recordingId: integer("recording_id").notNull(),
  slotKey: text("slot_key").notNull(),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("studio_slot_saves_file_idx").on(t.fileId), index("studio_slot_saves_rec_idx").on(t.recordingId)]);

/** Recording Studio projects: a saved studio session (timeline, clips, gaps, markers) to reopen later. */
export const studioProjects = pgTable("studio_projects", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  data: jsonb("data").notNull(),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* info@ Inbox (Abraham, Nov 12, 2026). Nothing here is ever deleted. */
export const inboxRaw = pgTable("inbox_raw", {
  uploadId: text("upload_id").primaryKey(),
  parts: integer("parts").notNull(),
  emailId: integer("email_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inboxRawChunks = pgTable(
  "inbox_raw_chunks",
  {
    uploadId: text("upload_id").notNull().references(() => inboxRaw.uploadId),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.idx] })],
);

export const inboxEmails = pgTable("inbox_emails", {
  id: serial("id").primaryKey(),
  messageId: text("message_id").unique(),
  uploadId: text("upload_id"),
  fromAddress: text("from_address").notNull(),
  fromName: text("from_name"),
  toAddress: text("to_address"),
  subject: text("subject"),
  textBody: text("text_body"),
  htmlBody: text("html_body"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
  customerId: integer("customer_id").references(() => customers.id),
  /** Gmail-style Inbox (Abraham, Nov 15, 2026): star, archive, trash (hidden only, never deleted) and labels. */
  starred: boolean("starred").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  trashedAt: timestamp("trashed_at", { withTimezone: true }),
  labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
  /** Gmail-style (Abraham, Nov 19, 2026): hidden from the Inbox until this time; Important; Spam (hidden only) */
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  important: boolean("important").notNull().default(false),
  spamAt: timestamp("spam_at", { withTimezone: true }),
  /** A516 (Dec 3, 2026): hidden by the Owner from other staff (only while the switch inboxHideOn is on) */
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("inbox_emails_received_idx").on(t.receivedAt)]);

export const inboxLabels = pgTable("inbox_labels", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  color: text("color").notNull().default("#2585D8"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("inbox_labels_name_idx").on(t.name)]);

/** Drafts save by themselves while writing; sending or discarding keeps the row (nothing is deleted). */
export const inboxDrafts = pgTable("inbox_drafts", {
  id: serial("id").primaryKey(),
  replyToEmailId: integer("reply_to_email_id").references(() => inboxEmails.id),
  forwardOfEmailId: integer("forward_of_email_id").references(() => inboxEmails.id),
  toAddress: text("to_address").notNull().default(""),
  subject: text("subject").notNull().default(""),
  body: text("body").notNull().default(""),
  userId: integer("user_id"),
  sentReplyId: integer("sent_reply_id"),
  discardedAt: timestamp("discarded_at", { withTimezone: true }),
  /** Schedule send (Nov 19, 2026): sent by the every-5-minutes job at this time, with its files and the catalog */
  sendAt: timestamp("send_at", { withTimezone: true }),
  fileIds: integer("file_ids").array().notNull().default(sql`'{}'::integer[]`),
  attachCatalog: boolean("attach_catalog").notNull().default(false),
  sendError: text("send_error"),
  /** The formatted version from the Compose bar (Nov 19, 2026) */
  bodyHtml: text("body_html"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inboxFiles = pgTable("inbox_files", {
  id: serial("id").primaryKey(),
  emailId: integer("email_id").references(() => inboxEmails.id),
  replyId: integer("reply_id"),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  complete: boolean("complete").notNull().default(false),
  tooBig: boolean("too_big").notNull().default(false),
  /** Over 18 MB (Abraham, Nov 18, 2026): kept in R2 (inbox-files/<id>/<piece>) and sent as a download link */
  inR2: boolean("in_r2").notNull().default(false),
  receivedBytes: integer("received_bytes").notNull().default(0),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inboxFileChunks = pgTable(
  "inbox_file_chunks",
  {
    fileId: integer("file_id").notNull().references(() => inboxFiles.id),
    idx: integer("idx").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fileId, t.idx] })],
);

export const inboxReplies = pgTable("inbox_replies", {
  id: serial("id").primaryKey(),
  /** The email being answered; null for a new email written in Admin (Abraham, Nov 13, 2026). */
  emailId: integer("email_id").references(() => inboxEmails.id),
  toAddress: text("to_address").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  sent: boolean("sent").notNull().default(false),
  error: text("error"),
  userId: integer("user_id"),
  /** sent (written by a person) | code (sign-in code) | catalog (a catalog we sent) | auto (automatic email) */
  kind: text("kind").notNull().default("sent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("inbox_replies_kind_idx").on(t.kind, t.createdAt)]);

/** Every staff sign-in, kept with its sign-out time (Abraham, Nov 20, 2026). No codes or passwords here. */
export const signIns = pgTable("sign_ins", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  /** password | sms_code | email_code | google */
  method: text("method").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  userAgent: text("user_agent"),
  signedInAt: timestamp("signed_in_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  signedOutAt: timestamp("signed_out_at", { withTimezone: true }),
  /** signed_out | revoked (deactivated or password reset) */
  endReason: text("end_reason"),
  /** Abraham, Nov 29, 2026: approximate place (city and state from Vercel's free request location), or null */
  location: text("location"),
  /** "Keep this device signed in" was ticked */
  keptSignedIn: boolean("kept_signed_in").notNull().default(false),
  /** The remembered device (known_devices) this sign-in came from */
  deviceId: integer("device_id"),
  /** First sign-in from this device */
  newDevice: boolean("new_device").notNull().default(false),
  /** The new-device alert waits for Shabbes / Yom Tov to end */
  alertPending: boolean("alert_pending").notNull().default(false),
}, (t) => [index("sign_ins_time_idx").on(t.signedInAt)]);

/**
 * Remembered devices (Abraham, Nov 29, 2026, 12:14 AM): a computer or phone where someone signed in successfully, known
 * by a lasting secure cookie (only its hash is kept). The Owner's remembered device can still sign in during a lockout
 * caused by wrong tries from elsewhere; it has its own wrong-try count. Removed devices stay listed (removed_at).
 */
export const knownDevices = pgTable(
  "known_devices",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    device: text("device"),
    location: text("location"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [index("known_devices_user_idx").on(t.userId)],
);

/* Stripe refunds, disputes, fees and payouts (Abraham, Nov 12, 2026). Nothing is ever deleted. */
/**
 * Books Spec (Dec 3, 2026), Phase 0 (D18 and the Owner authorization page): the paid services register. Each service
 * the business uses or might use, with its price and terms. "Approve" only records the Owner's yes with the price seen;
 * nothing here ever signs up, buys or turns a service on. status: listed | approved | declined | cancelled.
 */
export const paidServices = pgTable("paid_services", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  purpose: text("purpose").notNull().default(""),
  plan: text("plan").notNull().default(""),
  accounts: text("accounts").notNull().default(""),
  billing: text("billing").notNull().default(""),
  price: text("price").notNull().default(""),
  monthlyCents: integer("monthly_cents"),
  annualCents: integer("annual_cents"),
  overage: text("overage").notNull().default(""),
  trialEnds: date("trial_ends"),
  renewsOn: date("renews_on"),
  renewal: text("renewal").notNull().default(""),
  cancellation: text("cancellation").notNull().default(""),
  usage: text("usage").notNull().default(""),
  status: text("status").notNull().default("listed"),
  decidedBy: integer("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  priceSeen: text("price_seen"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Books Spec (Dec 3, 2026), rule 4 and the Additional Requirements, part 2: a refund someone other than the Owner
 * prepares. Nothing is refunded until the Owner approves that exact refund (amount, payment, order); each request is
 * used once. pending | approving | done | failed | declined.
 */
export const refundRequests = pgTable("refund_requests", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  paymentKey: text("payment_key").notNull(),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull(),
  balanceMode: text("balance_mode"),
  status: text("status").notNull().default("pending"),
  requestedBy: integer("requested_by"),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  decidedBy: integer("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  refundId: integer("refund_id"),
  error: text("error"),
});

export const orderRefunds = pgTable("order_refunds", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  amountCents: integer("amount_cents").notNull(),
  stripeRefundId: text("stripe_refund_id").unique(),
  /** succeeded | pending | failed */
  status: text("status").notNull(),
  error: text("error"),
  /** admin | stripe_dashboard */
  source: text("source").notNull().default("admin"),
  /** stripe | sola */
  provider: text("provider").notNull().default("stripe"),
  /** Decision 88 / D17: final (the default, as before) | balance (added back to the balance due) */
  balanceMode: text("balance_mode").notNull().default("final"),
  userId: integer("user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orderDisputes = pgTable("order_disputes", {
  id: serial("id").primaryKey(),
  stripeDisputeId: text("stripe_dispute_id").notNull().unique(),
  orderId: integer("order_id").references(() => orders.id),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason"),
  status: text("status").notNull(),
  evidenceDueBy: timestamp("evidence_due_by", { withTimezone: true }),
  evidenceSentAt: timestamp("evidence_sent_at", { withTimezone: true }),
  evidenceSentBy: integer("evidence_sent_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stripeBalanceLines = pgTable("stripe_balance_lines", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  amountCents: integer("amount_cents").notNull(),
  feeCents: integer("fee_cents").notNull().default(0),
  netCents: integer("net_cents").notNull(),
  description: text("description"),
  sourceId: text("source_id"),
  orderId: integer("order_id"),
  payoutId: text("payout_id"),
  happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
  availableOn: timestamp("available_on", { withTimezone: true }),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stripePayouts = pgTable("stripe_payouts", {
  id: text("id").primaryKey(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(),
  arrivalDate: timestamp("arrival_date", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every version of a phone line or message (Abraham, Nov 13, 2026): draft -> live -> replaced. Never deleted. */
export const promptVersions = pgTable("prompt_versions", {
  id: serial("id").primaryKey(),
  promptKey: text("prompt_key").notNull(),
  text: text("text").notNull(),
  /** draft | live | replaced | discarded */
  status: text("status").notNull(),
  note: text("note"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approvedBy: integer("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
}, (t) => [index("prompt_versions_key_idx").on(t.promptKey, t.createdAt)]);

/** Spoken answers recorded and typed up (speech to text), kept on the order and contact (Abraham, Nov 13, 2026). */
export const spokenAnswers = pgTable("spoken_answers", {
  id: serial("id").primaryKey(),
  callSid: text("call_sid").notNull(),
  /** name | address | email | catalog-local | catalog-domain */
  field: text("field").notNull(),
  recordingSid: text("recording_sid"),
  recordingUrl: text("recording_url"),
  durationSec: integer("duration_sec"),
  text: text("text"),
  /** pending | done | failed */
  status: text("status").notNull().default("pending"),
  error: text("error"),
  orderId: integer("order_id"),
  customerId: integer("customer_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("spoken_answers_call_idx").on(t.callSid)]);

/** Staff voicemail access by phone (Abraham, Nov 13, 2026): every PIN sign-in and lockout. result: ok | wrong_pin | locked | refused_locked | no_pin */
export const vmAccessLog = pgTable(
  "vm_access_log",
  {
    id: serial("id").primaryKey(),
    callSid: text("call_sid"),
    fromNumber: text("from_number"),
    result: text("result").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vm_access_log_created_idx").on(t.createdAt)],
);

/* Owner-only API Keys page (Abraham, Nov 14, 2026): values encrypted, shown as last 4 only; the log is append-only. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: serial("id").primaryKey(),
    /** The Vercel variable name, e.g. STRIPE_READ_KEY */
    name: text("name").notNull(),
    service: text("service").notNull(),
    purpose: text("purpose"),
    /** test | live */
    mode: text("mode").notNull().default("test"),
    valueEnc: text("value_enc").notNull(),
    last4: text("last4").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: integer("updated_by"),
    vercelSyncedAt: timestamp("vercel_synced_at", { withTimezone: true }),
    vercelError: text("vercel_error"),
  },
  (t) => [uniqueIndex("api_keys_name_idx").on(t.name)],
);

export const apiKeysLog = pgTable(
  "api_keys_log",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userId: integer("user_id"),
    /** open | unlock_code_sent | unlocked | failed_password | failed_code | locked_out | add | replace | delete | page_password_set */
    action: text("action").notNull(),
    keyName: text("key_name"),
    ok: boolean("ok").notNull().default(true),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("api_keys_log_at_idx").on(t.at)],
);

export const apiKeysUnlocks = pgTable("api_keys_unlocks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Delivery statuses with their times (Abraham, Nov 15, 2026): Booked, Out for delivery, Delivered, Out for pickup, Picked up, Problem reported. */
/** New plan EA-13 (migration 0178): one row per driver button press id, so a press sent twice is done once (driverActionIdsOn). */
export const driverActionIds = pgTable("driver_action_ids", {
  actionId: text("action_id").primaryKey(),
  userId: integer("user_id"),
  orderId: integer("order_id").notNull(),
  kind: text("kind").notNull(),
  result: jsonb("result").$type<{ ok: boolean; message: string }>(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const deliveryEvents = pgTable(
  "delivery_events",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull(),
    /** delivery | pickup */
    stop: text("stop").notNull(),
    /** out_for_delivery | delivered | out_for_pickup | picked_up | problem */
    stage: text("stage").notNull(),
    note: text("note"),
    userId: integer("user_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("delivery_events_order_idx").on(t.orderId, t.at)],
);

/* Equipment units (Abraham, Nov 15, 2026): each physical unit, its status history, and which unit serves which booking day. */
export const UNIT_STATUSES = ["available", "maintenance", "damaged", "missing", "unavailable"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const equipmentUnits = pgTable(
  "equipment_units",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").notNull(),
    /** e.g. CASTLE-01 */
    code: text("code").notNull(),
    serial: text("serial"),
    model: text("model"),
    purchaseDate: date("purchase_date"),
    purchasePriceCents: integer("purchase_price_cents"),
    replacementValueCents: integer("replacement_value_cents"),
    /** good | fair | poor */
    condition: text("condition").notNull().default("good"),
    location: text("location"),
    status: text("status").$type<UnitStatus>().notNull().default("available"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("equipment_units_code_idx").on(t.code)],
);

/** New plan WF-6-1: every catalog price change (applied_at set), and prices scheduled for a later day (applied_at null
 * until the daily job applies them, only while priceHistoryOn is on). Never deleted; a scheduled price is cancelled. */
export const productPrices = pgTable("product_prices", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull(),
  priceCents: integer("price_cents").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  reason: text("reason"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by"),
}, (t) => [index("product_prices_product_idx").on(t.productId, t.effectiveFrom)]); // migration 0138

/** New plan (Website-First p.6): an item's units blocked for a range of days (repair, maintenance, private use). Counted as
 * booked only while the setting stockBlocksOn is on. Ended, never deleted (migration 0137). */
export const stockBlocks = pgTable("stock_blocks", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull(),
  qty: integer("qty").notNull(),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  reason: text("reason").notNull(),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  endedBy: integer("ended_by"),
}, (t) => [index("stock_blocks_product_dates_idx").on(t.productId, t.fromDate, t.toDate)]); // migration 0137

export const unitStatusHistory = pgTable("unit_status_history", {
  id: serial("id").primaryKey(),
  unitId: integer("unit_id").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  reason: text("reason"),
  userId: integer("user_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per unit per rental day; the unique index means the database itself refuses a second booking of a unit on the same day. */
export const unitBookings = pgTable(
  "unit_bookings",
  {
    id: serial("id").primaryKey(),
    unitId: integer("unit_id").notNull(),
    day: date("day").notNull(),
    orderId: integer("order_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("unit_bookings_unit_day_idx").on(t.unitId, t.day), index("unit_bookings_order_idx").on(t.orderId)],
);

/**
 * Booking status history (Abraham, Nov 15, 2026): a database trigger saves every status change of an order (from,
 * to, time), so none can be missed. The app adds who made it and why when it knows.
 */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userId: integer("user_id"),
    reason: text("reason"),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId, t.at)],
);

/** Every run of a scheduled job (plan step 3, Abraham, Nov 15, 2026): retried up to 3 times; the Owner is emailed if it still fails. */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok"),
    attempts: integer("attempts").notNull().default(1),
    result: jsonb("result"),
    error: text("error"),
  },
  (t) => [index("job_runs_name_idx").on(t.name, t.startedAt)],
);

/** Sola PhonePay tries (Abraham, Nov 14, 2026): time, order, amount, matched or not. Never any card data. */
export const phonepayAttempts = pgTable(
  "phonepay_attempts",
  {
    id: serial("id").primaryKey(),
    /** Empty for an Owner custom charge without an order number */
    orderId: integer("order_id").references(() => orders.id),
    /** "order" (a caller paying an order) or "custom" (Owner custom charge from the owner voicemail menu) */
    kind: text("kind").notNull().default("order"),
    callSid: text("call_sid").notNull(),
    amountCents: integer("amount_cents").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    matched: boolean("matched"),
    solaRef: text("sola_ref"),
    last4: text("last4"),
    cardType: text("card_type"),
    note: text("note"),
    /** The payments subaccount's call that dialed Sola, so it can be hung up for sure before the next try */
    payLegSid: text("pay_leg_sid"),
    /** paid | declined | wrong_amount_voided | wrong_amount_not_voided | check_failed (Abraham, Nov 15, 2026) */
    result: text("result"),
    /** 1 to 6: which try this was on the call */
    tryNumber: integer("try_number").notNull().default(1),
    /** The caller's phone (declines are counted per phone over 24 hours) */
    callerPhone: text("caller_phone"),
    /** What the watcher saw in Sola while the call to Sola was up: "approved" | "declined" | "silence" (Nov 18, 2026) */
    solaSeen: text("sola_seen"),
    /** Box 147 (Nov 18, 2026): Sola refs that could belong to this try but were not certain; voided once a later try pays */
    unclearRefs: text("unclear_refs"),
    /** Sola hang-up helper (Nov 18, 2026): when it hung up the call to Sola at the end of Sola's sentence */
    helperEndedAt: timestamp("helper_ended_at", { withTimezone: true }),
    /** Music path (Nov 23, 2026): when the call to Sola joined the waiting caller (null = never joined) */
    bridgedAt: timestamp("bridged_at", { withTimezone: true }),
    /** Connect timing (Nov 25, 2026): the hold line started in the pay queue, and when it finished */
    holdStartedAt: timestamp("hold_started_at", { withTimezone: true }),
    holdDoneAt: timestamp("hold_done_at", { withTimezone: true }),
  },
  (t) => [index("phonepay_attempts_started_idx").on(t.startedAt)],
);

/** Numbers blocked from card payment by phone after too many declines in 24 hours; staff unlock them in Admin. */
export const phonepayBlocks = pgTable(
  "phonepay_blocks",
  {
    id: serial("id").primaryKey(),
    phone: text("phone").notNull(),
    blockedAt: timestamp("blocked_at", { withTimezone: true }).notNull().defaultNow(),
    declines: integer("declines").notNull().default(0),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }),
    unlockedBy: integer("unlocked_by"),
  },
  (t) => [index("phonepay_blocks_phone_idx").on(t.phone)],
);

/** Delivery and pickup photos (Abraham, Nov 15, 2026): the files live in Cloudflare R2 (free tier); only the key here. */
export const deliveryPhotos = pgTable(
  "delivery_photos",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull(),
    stop: text("stop").notNull(), // delivery | pickup
    storageKey: text("storage_key").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    takenBy: integer("taken_by"),
    takenByName: text("taken_by_name"),
    /** CR-12-9 (migration 0179): setup | condition | damage | other; null = not asked (photoTypesOn) */
    photoType: text("photo_type"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Main proof ED-18 (migration 0195): the phone's own id for the upload, so a retried upload is saved once */
    clientUploadId: text("client_upload_id"),
  },
  (t) => [index("delivery_photos_order_idx").on(t.orderId), uniqueIndex("delivery_photos_client_upload_idx").on(t.clientUploadId).where(sql`${t.clientUploadId} IS NOT NULL`)],
);

/** Main proof ED-25 (migration 0195): one-time keys for staff app calls that change something (apiOfflineSyncOn). */
export const apiIdempotency = pgTable("api_idempotency", {
  key: text("key").primaryKey(),
  userId: integer("user_id"),
  route: text("route").notNull(),
  requestHash: text("request_hash").notNull(),
  status: integer("status").notNull(),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Files sent and received with texts (Abraham, Nov 16, 2026): the files live in Cloudflare R2; only the key here. */
export const messageFiles = pgTable(
  "message_files",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id"),
    direction: text("direction").notNull(), // in | out
    contactPhone: text("contact_phone").notNull(),
    customerId: integer("customer_id"),
    orderId: integer("order_id"),
    storageKey: text("storage_key").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    fileName: text("file_name"),
    /** Incoming: where Twilio had the file (kept for the record; we serve our own copy). */
    sourceUrl: text("source_url"),
    userId: integer("user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("message_files_message_idx").on(t.messageId), index("message_files_customer_idx").on(t.customerId), index("message_files_order_idx").on(t.orderId)],
);

/** Addresses already placed on the map (delivery fees by area), so each address is looked up once. */
/** Address check with two backups (Abraham, Nov 27, 2026): orders whose house is not confirmed on the map yet, or whose
 * re-check found a problem. status: unconfirmed | problem | confirmed | stopped. alerts: [{ key, text, sentAt }]. */
export const addressChecks = pgTable("address_checks", {
  orderId: integer("order_id").primaryKey().references(() => orders.id),
  address: text("address").notNull(),
  status: text("status").notNull().default("unconfirmed"),
  problemKind: text("problem_kind"),
  problem: text("problem"),
  source: text("source"),
  /** What the customer paid for: local | area | outside, and the zone name on the order */
  paidKind: text("paid_kind"),
  paidZone: text("paid_zone"),
  tries: integer("tries").notNull().default(0),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
  lastAt: timestamp("last_at", { withTimezone: true }),
  nextAt: timestamp("next_at", { withTimezone: true }).notNull().defaultNow(),
  alerts: jsonb("alerts").$type<{ key: string; text: string; sentAt: string | null; claimAt?: string }[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("address_checks_next_idx").on(t.status, t.nextAt)]);

export const geocodeCache = pgTable("geocode_cache", {
  address: text("address").primaryKey(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Recording slots (Abraham, Nov 15, 2026): the exact text he confirmed and Hark's progress. Status is worked out:
 * Waiting for Abraham, Confirmed, Recorded, Uploaded. A text that changes after confirming goes back to waiting. */
export const recordingSlots = pgTable("recording_slots", {
  key: text("key").primaryKey(),
  confirmedText: text("confirmed_text"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  confirmedBy: integer("confirmed_by"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }),
  recordedBy: integer("recorded_by"),
});

/**
 * A discount for a specific customer (Abraham, Nov 17-18, 2026): by phone number, dollars off or percent off the
 * rentals, before sales tax. Website and Admin only (the phone reads the total with it, never mentions it). Stays on
 * every booking until turned off, with an optional end date. Never combined with an offer: the bigger saving applies.
 */
export const customerDiscounts = pgTable(
  "customer_discounts",
  {
    id: serial("id").primaryKey(),
    phone: text("phone").notNull(),
    kind: text("kind").notNull(), // "amount" | "percent"
    amountCents: integer("amount_cents"),
    percent: numeric("percent", { precision: 5, scale: 2 }),
    endsOn: date("ends_on"),
    note: text("note").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    turnedOffAt: timestamp("turned_off_at", { withTimezone: true }),
  },
  (t) => [index("customer_discounts_phone_idx").on(t.phone)],
);


/** The community directory (Abraham, Nov 23, 2026): the phone address lookup source. Owner only; never a customer. */
export const directoryEntries = pgTable(
  "directory_entries",
  {
    id: serial("id").primaryKey(),
    lastName: text("last_name").notNull(),
    firstName: text("first_name").notNull().default(""),
    house: text("house").notNull(),
    street: text("street").notNull(),
    unit: text("unit"),
    town: text("town").notNull(),
    state: text("state").notNull().default("NY"),
    zip: text("zip").notNull(),
    phone: text("phone"),
    areaPrinted: text("area_printed"),
    // Directory list as a sheet (Nov 23, 2026): Yiddish names (Hebrew letters) and the row order
    yiddishLastName: text("yiddish_last_name").notNull().default(""),
    yiddishFirstName: text("yiddish_first_name").notNull().default(""),
    sortOrder: doublePrecision("sort_order"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("directory_entries_phone_idx").on(t.phone), index("directory_entries_sort_idx").on(t.sortOrder)],
);

/** Every voicemail action by phone (Abraham, Nov 23, 2026): shown in Admin Voicemail with date, time and who. */
export const voicemailActions = pgTable("voicemail_actions", {
  id: serial("id").primaryKey(),
  boxId: integer("box_id"),
  voicemailId: integer("voicemail_id"),
  userId: integer("user_id"),
  action: text("action").notNull(),
  detail: text("detail"),
  callSid: text("call_sid"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Admin handoff Phase 2 (Nov 26, 2026): every Admin setting change as a version. Draft (does not affect customers),
 * live (published by the Owner), discarded. Never edited or deleted: undo publishes the earlier value as a new version.
 */
export const configVersions = pgTable(
  "config_versions",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    value: jsonb("value"),
    previous: jsonb("previous"),
    // replaced: was live, then a newer value went live (Hark's review M13/L8, Nov 26, 2026)
    status: text("status").$type<"draft" | "live" | "discarded" | "replaced">().notNull().default("draft"),
    reason: text("reason"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: integer("published_by"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [index("config_versions_key_idx").on(t.key, t.createdAt), uniqueIndex("config_versions_one_draft").on(t.key).where(sql`${t.status} = 'draft'`)],
);

/** O-21 (deep check, Dec 2, 2026): problems the code hit, kept 60 days, shown in System status (migration 0122). */
export const errorLog = pgTable(
  "error_log",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    where: text("where_").notNull(),
    message: text("message").notNull(),
    orderId: integer("order_id"),
  },
  (t) => [index("error_log_at_idx").on(t.at)],
);

/** O47: Resend's delivery notices for each email (see drizzle/0141_email_bounces.sql). */
export const emailEvents = pgTable(
  "email_events",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    noticeId: text("notice_id").notNull(),
    type: text("type").notNull(),
    email: text("email").notNull(),
    subject: text("subject"),
    detail: text("detail"),
  },
  (t) => [uniqueIndex("email_events_notice_idx").on(t.noticeId), index("email_events_email_idx").on(t.email, t.at)],
);

/** Deep check W-03 (Dec 2, 2026): order emails kept over Shabbos / Yom Tov, sent right after it ends (drizzle/0121). */
export const heldEmails = pgTable("held_emails", {
  id: serial("id").primaryKey(),
  toAddress: text("to_address").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  attachments: jsonb("attachments").$type<{ filename: string; content: string }[]>().notNull().default([]),
  opts: jsonb("opts").$type<Record<string, unknown>>().notNull().default({}),
  holdKind: text("hold_kind").notNull(),
  sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  tries: integer("tries").notNull().default(0),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Deep check W-09 (Dec 2, 2026): website visit numbers, daily totals only (no personal data), drizzle/0123. */
export const siteVisitDays = pgTable(
  "site_visit_days",
  {
    day: date("day", { mode: "string" }).notNull(),
    kind: text("kind").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ name: "site_visit_days_pk", columns: [t.day, t.kind] })],
);

/** New plan NP-W28..W33 (Website-First 3.2 F and G, Dec 3, 2026): a website inquiry is a lead only, never an order or a hold. */
export const websiteInquiries = pgTable(
  "website_inquiries",
  {
    id: serial("id").primaryKey(),
    /** contact | organization */
    kind: text("kind").notNull(),
    /** new | assigned | contacted | awaiting_customer | quote_requested | converted | not_proceeding | spam */
    status: text("status").notNull().default("new"),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    eventDate: date("event_date", { mode: "string" }),
    town: text("town"),
    address: text("address"),
    interest: text("interest"),
    message: text("message"),
    callbackTime: text("callback_time"),
    orgName: text("org_name"),
    attendance: integer("attendance"),
    poRequired: boolean("po_required").notNull().default(false),
    location: text("location"),
    /** The two boxes as the customer left them (never ticked in advance). Not a texting sign-up by themselves. */
    orderTextsAsked: boolean("order_texts_asked").notNull().default(false),
    promoTextsAsked: boolean("promo_texts_asked").notNull().default(false),
    /** The exact box words the customer saw */
    consentWords: text("consent_words"),
    sourcePage: text("source_page"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    /** Same phone or email as an open inquiry from the last 30 days: kept, linked to the first, no second alert */
    duplicateOf: integer("duplicate_of"),
    /** Linked to a customer record by staff only (never automatically) */
    customerId: integer("customer_id"),
    assignedTo: integer("assigned_to"),
    staffNotes: text("staff_notes").notNull().default(""),
    /** [{ at, by, what }] every change */
    history: jsonb("history").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("website_inquiries_phone_idx").on(t.phone), index("website_inquiries_status_idx").on(t.status, t.createdAt)],
);

/** Books deep check B-31 (Dec 3, 2026): a sales tax return marked filed and paid (one per period). */
export const bookTaxFilings = pgTable(
  "book_tax_filings",
  {
    id: serial("id").primaryKey(),
    periodLabel: text("period_label").notNull(),
    periodFrom: date("period_from", { mode: "string" }).notNull(),
    periodTo: date("period_to", { mode: "string" }).notNull(),
    filedOn: date("filed_on", { mode: "string" }).notNull(),
    confirmation: text("confirmation"),
    amountCents: integer("amount_cents").notNull().default(0),
    entryId: integer("entry_id"),
    filedBy: integer("filed_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("book_tax_filings_period_idx").on(t.periodLabel)],
);

/** Books deep check B-33 (Dec 3, 2026): cash and checks taken to the bank together (one bank deposit). */
export const bookDeposits = pgTable("book_deposits", {
  id: serial("id").primaryKey(),
  depositDate: date("deposit_date", { mode: "string" }).notNull(),
  totalCents: integer("total_cents").notNull(),
  notes: text("notes"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookDepositItems = pgTable(
  "book_deposit_items",
  {
    id: serial("id").primaryKey(),
    depositId: integer("deposit_id").notNull(),
    entryId: integer("entry_id").notNull(),
  },
  (t) => [uniqueIndex("book_deposit_items_entry_idx").on(t.entryId)],
);

/** Books deep check B-34 (Dec 3, 2026): card chargebacks (disputes); a lost one is booked once as money out. */
export const bookChargebacks = pgTable(
  "book_chargebacks",
  {
    id: serial("id").primaryKey(),
    /** sola | stripe | other */
    provider: text("provider").notNull(),
    orderId: integer("order_id"),
    amountCents: integer("amount_cents").notNull(),
    feeCents: integer("fee_cents").notNull().default(0),
    disputeDate: date("dispute_date", { mode: "string" }).notNull(),
    reason: text("reason"),
    /** open | won | lost */
    status: text("status").notNull().default("open"),
    stripeDisputeId: text("stripe_dispute_id"),
    bookedAt: timestamp("booked_at", { withTimezone: true }),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("book_chargebacks_stripe_idx").on(t.stripeDisputeId)],
);

/** New plan WF-8-2 / WF-8-6 (migration 0150): the Owner's vehicles. Turned off, never deleted. */
export const vehicles = pgTable("vehicles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** how many items it can carry in a day; null = not checked */
  capacity: integer("capacity"),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("vehicles_name_lower_idx").on(sql`lower(${t.name})`)]);

/** New plan WF-4.2-3 (migration 0151): a customer's other phones, emails, addresses and people who may act for them. Removed, never deleted. */
export const customerContacts = pgTable(
  "customer_contacts",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id").notNull(),
    /** phone | email | address | person */
    kind: text("kind").notNull(),
    value: text("value").notNull(),
    label: text("label"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: integer("removed_by"),
  },
  (t) => [index("customer_contacts_customer_idx").on(t.customerId)],
);

/** New plan WF-4.4-7 / WF-4.4-8 (migration 0152): each save of a New Booking quote, with the Books quote made from it. */
export const posQuoteVersions = pgTable(
  "pos_quote_versions",
  {
    id: serial("id").primaryKey(),
    /** The first version's id (the same for every version of one quote) */
    quoteId: integer("quote_id"),
    version: integer("version").notNull(),
    bookInvoiceId: integer("book_invoice_id"),
    eventDate: date("event_date", { mode: "string" }).notNull(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone"),
    form: jsonb("form").$type<Record<string, unknown>>().notNull(),
    totalCents: integer("total_cents"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pos_quote_versions_quote_version_idx").on(t.quoteId, t.version)],
);

/**
 * Books Spec (Dec 3, 2026) P2-22, P2-45, P2-57 to P2-60: collection notes, staff reimbursement requests, insurance
 * policies and claims, permits, inspections, certifications, vehicle registrations, certificates. Never deleted.
 * kind: collection | reimbursement | insurance | claim | permit; status: open | approved | declined | closed.
 */
export const bookRecords = pgTable(
  "book_records",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    details: jsonb("details").$type<Record<string, string>>().notNull().default({}),
    orderId: integer("order_id"),
    customerId: integer("customer_id"),
    amountCents: integer("amount_cents"),
    startsOn: date("starts_on", { mode: "string" }),
    endsOn: date("ends_on", { mode: "string" }),
    followUpOn: date("follow_up_on", { mode: "string" }),
    status: text("status").notNull().default("open"),
    fileId: integer("file_id"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: integer("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("book_records_kind_idx").on(t.kind, t.status)],
);

/** Books Spec (Dec 3, 2026) P4-16 to P4-18: consumable supplies, apart from rental equipment. */
export const bookSupplies = pgTable("book_supplies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  unit: text("unit").notNull().default("each"),
  reorderAt: integer("reorder_at").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("book_supplies_name_idx").on(sql`lower(${t.name})`)]);

/** Every stock movement; kind: received | used | reserved | released | damaged | counted. Never changed or deleted. */
export const bookSupplyMoves = pgTable(
  "book_supply_moves",
  {
    id: serial("id").primaryKey(),
    supplyId: integer("supply_id").notNull(),
    kind: text("kind").notNull(),
    qty: integer("qty").notNull(),
    reason: text("reason"),
    orderId: integer("order_id"),
    override: boolean("override").notNull().default(false),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("book_supply_moves_supply_idx").on(t.supplyId)],
);

/** New plan WF-3.3-2 (Dec 3, 2026), migration 0159: a draft of a live Catalog item's changes (catalogDraftsOn). */
export const catalogDrafts = pgTable(
  "catalog_drafts",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").notNull(),
    fields: jsonb("fields").$type<Record<string, string>>().notNull(),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedBy: integer("published_by"),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    discardedBy: integer("discarded_by"),
  },
  (t) => [uniqueIndex("catalog_drafts_open_idx").on(t.productId).where(sql`${t.publishedAt} IS NULL AND ${t.discardedAt} IS NULL`)],
);

/** New plan, Abraham's list of Dec 3, 2026 (migration 0180): customer extras, read only while each switch is on. */
export const customerProfiles = pgTable("customer_profiles", {
  customerId: integer("customer_id").primaryKey(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  custom: jsonb("custom").$type<Record<string, string>>().notNull().default({}),
  referredBy: text("referred_by"),
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  blockedReason: text("blocked_reason"),
  blockedBy: integer("blocked_by"),
  idOnFile: text("id_on_file"),
  checklist: jsonb("checklist").$type<Record<string, boolean>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/** Files kept on an order or a customer (Cloudflare R2, inside the free limit); removed, never deleted (0180). */
export const recordFiles = pgTable("record_files", {
  id: serial("id").primaryKey(),
  entityType: text("entity_type").$type<"order" | "customer">().notNull(),
  entityId: integer("entity_id").notNull(),
  r2Key: text("r2_key").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type"),
  sizeBytes: integer("size_bytes"),
  reuse: boolean("reuse").notNull().default(false),
  source: text("source").notNull().default("upload"),
  uploadedBy: integer("uploaded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  removedBy: integer("removed_by"),
}, (t) => [index("record_files_entity_idx").on(t.entityType, t.entityId)]);
/** A staff-only notes thread on an order (0180). */
export const orderNotesThread = pgTable("order_notes_thread", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  userId: integer("user_id"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("order_notes_thread_order_idx").on(t.orderId, t.createdAt)]);
/** Order extras (0180): coordinator, lost, checklist, archive, lines kept off the invoice, hidden group words. */
export const orderExtras = pgTable("order_extras", {
  orderId: integer("order_id").primaryKey(),
  coordinatorId: integer("coordinator_id"),
  project: text("project"),
  lostAt: timestamp("lost_at", { withTimezone: true }),
  lostReason: text("lost_reason"),
  checklist: jsonb("checklist").$type<{ text: string; color: string; done: boolean }[]>().notNull().default([]),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: integer("archived_by"),
  offInvoiceLines: jsonb("off_invoice_lines").$type<number[]>().notNull().default([]),
  hideGroup: jsonb("hide_group").$type<{ title?: boolean; dates?: boolean }>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/** Staff entries (0181): shift offers, time off, training, safety, surveys, event reports. */
export const staffEntries = pgTable("staff_entries", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  userId: integer("user_id"),
  orderId: integer("order_id"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("open"),
  decidedBy: integer("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("staff_entries_kind_idx").on(t.kind, t.status, t.createdAt)]);

/** New plan A294: order templates, a named set of items to load on New Booking (orderTemplatesOn). Never deleted. */
export const orderTemplates = pgTable("order_templates", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  items: jsonb("items").$type<Record<string, number>>().notNull().default({}),
  notes: text("notes"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
});

/** New plan A195 A198 A216 A222 CR-4-6 CR-5.4-1: staff-only extras per Catalog item (one row each; each switch Off). */
export const itemExtras = pgTable("item_extras", {
  productId: integer("product_id").primaryKey(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  custom: jsonb("custom").$type<Record<string, string>>().notNull().default({}),
  salesOnly: boolean("sales_only").notNull().default(false),
  staffPhotoUrl: text("staff_photo_url"),
  weightLbs: integer("weight_lbs"),
  minAge: integer("min_age"),
  setupSteps: text("setup_steps"),
  insideNotes: text("inside_notes"),
  inspection: text("inspection"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** New plan documents (Dec 3, 2026): the Owner's templates for contracts, waivers and other signable documents (signDocsOn). */
export type DocSection = { title: string; body: string; initials?: boolean; required?: boolean; cancellation?: boolean; onlyIfItem?: string };
export type DocField = { label: string; required?: boolean };
export const docTemplates = pgTable("doc_templates", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  sections: jsonb("sections").$type<DocSection[]>().notNull().default([]),
  fields: jsonb("fields").$type<DocField[]>().notNull().default([]),
  options: jsonb("options").$type<Record<string, unknown>>().notNull().default({}),
  version: integer("version").notNull().default(1),
  linkToken: text("link_token"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
});

/** Each document made from a template: its exact words (sections) are kept with a fingerprint, then signed. Never deleted. */
export const signedDocs = pgTable(
  "signed_docs",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id").notNull(),
    templateVersion: integer("template_version").notNull(),
    orderId: integer("order_id"),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    sections: jsonb("sections").$type<DocSection[]>().notNull().default([]),
    fields: jsonb("fields").$type<DocField[]>().notNull().default([]),
    contentHash: text("content_hash").notNull(),
    token: text("token").notNull(),
    status: text("status").notNull().default("waiting"),
    signerName: text("signer_name"),
    signerData: jsonb("signer_data").$type<Record<string, unknown>>().notNull().default({}),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    signedHow: text("signed_how"),
    countersignedBy: integer("countersigned_by"),
    countersignedAt: timestamp("countersigned_at", { withTimezone: true }),
    paperReceivedAt: timestamp("paper_received_at", { withTimezone: true }),
    paperNote: text("paper_note"),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("signed_docs_token_idx").on(t.token), index("signed_docs_order_idx").on(t.orderId)],
);

/**
 * New plan WF-8 / CA-1 / ED-1 (migration 0173): staff keys for /api/v1/staff (apiV1On, Off). One staff member per key;
 * kind "office" or "delivery" (a delivery key never gets money fields); scopes = what it may do. Only a hash of the key
 * is kept. Revoked keys stay on record (revokedAt); nothing is deleted.
 */
export const staffApiKeys = pgTable(
  "staff_api_keys",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull(),
    label: text("label").notNull(),
    kind: text("kind").$type<"office" | "delivery">().notNull().default("delivery"),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: integer("revoked_by"),
  },
  (t) => [uniqueIndex("staff_api_keys_hash_idx").on(t.keyHash), index("staff_api_keys_user_idx").on(t.userId)],
);

/**
 * Main proof part 1 (migration 0194): one profile per customer ("customer") or venue ("venue", a saved address in
 * customer_contacts) or order ("order", CR-B31 line tax snapshot, src/lib/line-tax-snapshot.ts): billing address
 * (tags, referred by and block are Admin's customer_profiles), purchase order details, consolidated
 * billing, and the venue's access, map pin, permit and surface or power notes (src/lib/record-profiles.ts). Written
 * and read only while customerProfileExtrasOn, orgBillingDetailsOn, venueDetailsOn or lineTaxSnapshotOn is on (all Off).
 */
export const recordProfiles = pgTable(
  "record_profiles",
  {
    id: serial("id").primaryKey(),
    entityType: text("entity_type").$type<"customer" | "venue" | "order">().notNull(),
    entityId: integer("entity_id").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    updatedBy: integer("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("record_profiles_entity_idx").on(t.entityType, t.entityId)],
);

/* ---- Payments: Abraham's approved list of 26 items (Dec 3, 2026; migration 0190). Each table is used only while its
   Admin switch is on (all Off by default). Records only: nothing here charges, refunds or voids a card. ---- */

/** A58/A59: a refundable security deposit, separate from the rental price (held, returned, or kept with a reason). */
export const securityDeposits = pgTable("security_deposits", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  amountCents: integer("amount_cents").notNull(),
  /** how it was taken: cash | check | zelle | bank | other | card (recorded only) */
  method: text("method").notNull(),
  /** held | returned | kept */
  status: text("status").notNull().default("held"),
  keptCents: integer("kept_cents").notNull().default(0),
  note: text("note"),
  createdBy: integer("created_by"),
  decidedBy: integer("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("security_deposits_order_idx").on(t.orderId)]);

/** A98/A99/A215: gift cards issued in Admin (Owner only) and their balance. */
export const giftCards = pgTable("gift_cards", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  initialCents: integer("initial_cents").notNull(),
  balanceCents: integer("balance_cents").notNull(),
  customerId: integer("customer_id"),
  /** A215: the order the gift card was sold on (a gift card item), if any */
  soldOnOrderId: integer("sold_on_order_id"),
  /** active | cancelled */
  status: text("status").notNull().default("active"),
  note: text("note"),
  issuedBy: integer("issued_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A99: each gift card change (issued +, used on an order -), its history. */
export const giftCardUses = pgTable("gift_card_uses", {
  id: serial("id").primaryKey(),
  giftCardId: integer("gift_card_id").notNull().references(() => giftCards.id),
  orderId: integer("order_id"),
  cents: integer("cents").notNull(),
  note: text("note"),
  byUser: integer("by_user"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A101: loyalty points, each earned (+) or used (-) line. */
export const loyaltyEntries = pgTable("loyalty_entries", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").notNull(),
  points: integer("points").notNull(),
  orderId: integer("order_id"),
  note: text("note"),
  byUser: integer("by_user"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("loyalty_entries_customer_idx").on(t.customerId)]);

/** CR-B07/CR-B70/A106: an itemized charge after the event, proposed by staff and reviewed by the Owner. */
export const postEventCharges = pgTable("post_event_charges", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  /** notReady | damage | lateReturn | waiver | tip */
  kind: text("kind").notNull(),
  item: text("item"),
  amountCents: integer("amount_cents").notNull(),
  note: text("note"),
  /** proposed | approved | declined */
  status: text("status").notNull().default("proposed"),
  proposedBy: integer("proposed_by"),
  decidedBy: integer("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  /** the order's service line the approval added */
  serviceId: integer("service_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("post_event_charges_order_idx").on(t.orderId)]);
