# Booking Data Diagram (ERD)

Plan item CR-19. Written by hand from `src/lib/db/schema.ts` and the database built from `drizzle/` as they are on
Dec 3, 2026. It shows only the core booking tables (15 of the 114). Every table is described in
`docs/data-dictionary.md`; the generated diagram of all links is `docs/handover/database-diagram.md`.

## How to Read It

- A **solid line** is a real database link (foreign key). The label names the column and what happens on delete.
- A **dotted line** is a link the app keeps but the database does not enforce (no foreign key).
- `PK` is the key column; `FK` is a column that points to another table. Money columns are in **cents**.
- **No action** means the database refuses to delete the parent while a child row points to it. **Cascade** means
  deleting the parent deletes the child rows too.

```mermaid
erDiagram
    customers ||--o{ customer_contacts : "customer_id (no action)"
    customers |o--o{ orders : "customer_id (no action)"
    orders ||--o{ order_items : "order_id (cascade)"
    orders ||--o{ order_services : "order_id (cascade)"
    orders ||--o{ order_status_history : "order_id (cascade)"
    orders ||..o{ delivery_events : "order_id (not linked)"
    products ||--o{ order_items : "product_id (no action)"
    products ||--o{ equipment_units : "product_id (no action)"
    products ||--o{ stock_blocks : "product_id (no action)"
    equipment_units ||--o{ unit_bookings : "unit_id (no action)"
    orders ||--o{ unit_bookings : "order_id (no action)"
    orders ||--o{ order_refunds : "order_id (no action)"
    orders ||--o{ refund_requests : "order_id (no action)"
    orders |o--o{ order_disputes : "order_id (no action)"
    orders |o--o{ phonepay_attempts : "order_id (no action)"

    customers {
        int id PK
        text name "personal"
        text phone "personal"
        text email "personal"
        text address "personal"
        bool sms_opt_out
        bool marketing_opt_in
    }
    customer_contacts {
        int id PK
        int customer_id FK
        text kind "phone, email, address, person"
        text value "personal"
        timestamptz removed_at
    }
    orders {
        int id PK
        text status "HOLD ... HOLD_EXPIRED"
        text channel "PHONE, POS, WEB"
        int customer_id FK
        date event_date
        date pickup_date
        text delivery_address "personal"
        int subtotal_cents "cents"
        int delivery_fee_cents "cents"
        int tax_cents "cents"
        int total_cents "cents"
        int paid_cents "cents"
        int refunded_cents "cents"
        text payment_method
        text sola_ref_num
        text stripe_payment_id
        int payment_group_id
        timestamptz hold_expires_at
    }
    order_items {
        int id PK
        int order_id FK
        int product_id FK
        int qty
        int unit_price_cents "cents"
    }
    order_services {
        int id PK
        int order_id FK
        text name
        int amount_cents "cents"
        bool taxable
        timestamptz locked_at
    }
    order_status_history {
        int id PK
        int order_id FK
        text from_status
        text to_status
        timestamptz at
        int user_id
    }
    delivery_events {
        int id PK
        int order_id "not linked"
        text stop "delivery or pickup"
        text stage
        timestamptz at
    }
    products {
        int id PK
        int category_id FK
        text name
        int price_cents "cents"
        int quantity "units owned"
        text stock_group
    }
    equipment_units {
        int id PK
        int product_id FK
        text code "unique"
        text status
        int replacement_value_cents "cents"
    }
    unit_bookings {
        int id PK
        int unit_id FK
        date day "unique with unit_id"
        int order_id FK
    }
    stock_blocks {
        int id PK
        int product_id FK
        int qty
        date from_date
        date to_date
        timestamptz ended_at
    }
    order_refunds {
        int id PK
        int order_id FK
        int amount_cents "cents"
        text provider "stripe or sola"
        text status
    }
    refund_requests {
        int id PK
        int order_id FK
        int amount_cents "cents"
        text status
        int refund_id "not linked"
    }
    order_disputes {
        int id PK
        int order_id FK
        text stripe_dispute_id "unique"
        int amount_cents "cents"
        text status
    }
    phonepay_attempts {
        int id PK
        int order_id FK
        text call_sid
        int amount_cents "cents"
        text result
        text caller_phone "personal"
    }
```

## Notes

- **There is no payments table.** A payment is saved on the order (`paid_cents`, `payment_method`, `sola_ref_num`,
  `stripe_payment_id`, `card_last4`) and as an income row in Books (`book_entries`, by `order_id` and `ref`, not
  linked). The tables shown under the order are refunds, refund requests, disputes and phone payment tries.
- **Status history is filled by the database.** The trigger `order_status_history_trg` on `orders` writes a row on
  every status change; `src/lib/status-history.ts` adds who and why.
- **Cascade on order lines.** Deleting an order deletes its items, services and status history. Orders are meant to
  be cancelled, never deleted; the trigger `orders_no_delete` refuses a delete only while the Owner's switch
  `ordersNoDeleteOn` is on (off by default). A refund, dispute, phone payment try, unit booking or terms acceptance
  on the order (all "no action") also stops the delete.
- **One unit, one day.** `unit_bookings` has a unique index on (`unit_id`, `day`), so the database refuses the same
  physical unit twice on one day.
- **Left out to keep it readable:** `categories` (above `products`), `admin_users` and `vehicles` (drivers, helpers
  and vehicles on each stop), `terms_acceptances`, `address_checks`, `call_sessions`, `messages`, `delivery_photos`
  and `book_entries`. They are all in `docs/data-dictionary.md`.
