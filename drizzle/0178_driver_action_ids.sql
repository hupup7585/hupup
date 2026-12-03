-- New plan EA-13 (Employee App spec p.5; approved Dec 3, 2026): each driver button press carries an action id; a press
-- sent twice (a retry on a weak signal) is done once. Used only while driverActionIdsOn (app_settings, default Off) is
-- on. New empty table; no data changed.
CREATE TABLE IF NOT EXISTS "driver_action_ids" (
  "action_id" text PRIMARY KEY NOT NULL,
  "user_id" integer,
  "order_id" integer NOT NULL,
  "kind" text NOT NULL,
  "result" jsonb,
  "at" timestamp with time zone DEFAULT now() NOT NULL
);
