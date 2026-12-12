-- Roles get an id. Existing rows keep their name as id (ADR 0019); new rows get a CUID2 from the app.
ALTER TABLE "firm_role" ADD COLUMN "id" text;--> statement-breakpoint
UPDATE "firm_role" SET "id" = "name";--> statement-breakpoint
ALTER TABLE "firm_role" DROP CONSTRAINT "firm_role_pkey";--> statement-breakpoint
ALTER TABLE "firm_role" ALTER COLUMN "id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "firm_role" ADD PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "firm_role" ADD CONSTRAINT "firm_role_name_unique" UNIQUE("name");
