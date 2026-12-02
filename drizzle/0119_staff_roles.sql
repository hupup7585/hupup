-- Staff roles and permissions (Abraham, Dec 1, 2026, 10:31 PM ET): the Owner creates roles with any name and ticks what
-- each can see and do; Secretary and Delivery start as preset roles with what they could do before (plus Leah's approvals,
-- Q61). Each staff record also gets its role and a PIN (kept as a hash). Additive only.
CREATE TABLE IF NOT EXISTS "staff_roles" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL UNIQUE,
  "perms" text[] NOT NULL DEFAULT '{}'::text[],
  "preset" text UNIQUE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO "staff_roles" ("name", "perms", "preset") VALUES ('Secretary', ARRAY['/admin/search', '/admin/messages', '/admin/calendar', '/admin/orders', '/admin/bookings-by-date', '/admin/pos', '/admin/customers', '/admin/units', '/admin/deliveries', '/admin/calls', '/admin/voicemail', '/admin/campaigns', '/admin/compliance', '/admin/phone/card-blocks', '/admin/tasks', 'action:editOrderAdd', 'action:approveOrders', 'action:approveWording', 'action:approveSettings']::text[], 'secretary') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "staff_roles" ("name", "perms", "preset") VALUES ('Delivery', ARRAY['/admin/deliveries', '/admin/tasks']::text[], 'delivery') ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "role_id" integer;
--> statement-breakpoint
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "pin_hash" text;
