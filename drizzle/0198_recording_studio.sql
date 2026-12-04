-- Recording Studio (Abraham, Dec 4, 2026): the studio's own files, their pieces and saved projects. Used only while
-- the Owner's switch recordingStudio (app_settings, default Off) is on. New empty tables; no existing data changed.
CREATE TABLE IF NOT EXISTS "studio_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"source" text NOT NULL,
	"parent_id" integer,
	"recording_id" integer,
	"slot_key" text,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"seconds" real,
	"voice" text,
	"speed_percent" integer,
	"text" text,
	"text_status" text,
	"note" text,
	"complete" boolean DEFAULT false NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "studio_files_parent_idx" ON "studio_files" ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "studio_files_slot_idx" ON "studio_files" ("slot_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "studio_file_chunks" (
	"file_id" integer NOT NULL REFERENCES "studio_files"("id"),
	"idx" integer NOT NULL,
	"data" bytea NOT NULL,
	CONSTRAINT "studio_file_chunks_file_id_idx_pk" PRIMARY KEY("file_id","idx")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "studio_slot_saves" (
	"id" serial PRIMARY KEY NOT NULL,
	"file_id" integer NOT NULL REFERENCES "studio_files"("id"),
	"recording_id" integer NOT NULL,
	"slot_key" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "studio_slot_saves_file_idx" ON "studio_slot_saves" ("file_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "studio_slot_saves_rec_idx" ON "studio_slot_saves" ("recording_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "studio_projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
