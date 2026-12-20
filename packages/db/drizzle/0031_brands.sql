CREATE TABLE "brands" (
	"id" text PRIMARY KEY NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"hosts" text[] DEFAULT '{}' NOT NULL,
	"listed" boolean DEFAULT false NOT NULL,
	"brand" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
-- The one Brand a Firm had becomes its default Brand, named after the Firm.
INSERT INTO "brands" ("id", "position", "name", "brand")
SELECT 'main', 0, "name", "brand" FROM "firm";
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "brand_id" text;--> statement-breakpoint
UPDATE "products" SET "brand_id" = 'main';--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "brand_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "firm" DROP COLUMN "brand";
