ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "timezone" text DEFAULT 'Asia/Jakarta' NOT NULL;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "working_days" text[] DEFAULT ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat']::text[] NOT NULL;

ALTER TABLE "work_stages" ADD COLUMN IF NOT EXISTS "template_id" uuid REFERENCES "checklist_templates"("id") ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS "inspection_schedules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "template_id" uuid NOT NULL REFERENCES "checklist_templates"("id") ON DELETE RESTRICT,
  "title" text NOT NULL,
  "frequency" text NOT NULL,
  "day_of_week" integer,
  "day_of_month" integer,
  "assignee_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "site_zone" text DEFAULT 'General' NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "last_run_at" timestamp with time zone,
  "next_run_at" timestamp with time zone,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "schedule_id" uuid REFERENCES "inspection_schedules"("id") ON DELETE SET NULL;
ALTER TABLE "inspections" ADD COLUMN IF NOT EXISTS "scheduled_date" date;

CREATE UNIQUE INDEX IF NOT EXISTS "inspections_schedule_date_uidx"
  ON "inspections" ("schedule_id", "scheduled_date")
  WHERE "schedule_id" IS NOT NULL AND "scheduled_date" IS NOT NULL;
