-- Books deep check B-19 (Dec 3, 2026): the activity log is append-only. The "only once" claims (a button pressed twice,
-- one automatic email reply per sender) move to their own table, which may be cleaned; the activity log then refuses
-- DELETE, and refuses UPDATE of its Books lines (other sections still update their own pending sign-up rows).
CREATE TABLE IF NOT EXISTS "action_claims" (
  "id" serial PRIMARY KEY,
  "key" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "action_claims_key_idx" ON "action_claims" ("key", "expires_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_log_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'The activity log is never deleted';
END; $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_log_books_no_update() RETURNS trigger AS $$
BEGIN
  IF OLD.action LIKE 'books.%' THEN
    RAISE EXCEPTION 'The activity log of the books is never changed';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_log_no_delete ON audit_log;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_no_delete();
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_log_books_no_update ON audit_log;
--> statement-breakpoint
CREATE TRIGGER audit_log_books_no_update BEFORE UPDATE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_books_no_update();
