ALTER TABLE "brokers" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_brokers" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Keep the order rows are read in today (scan order) until the next save.
UPDATE "brokers" SET "position" = o.n FROM (SELECT "id", row_number() OVER () - 1 AS n FROM "brokers") o WHERE "brokers"."id" = o."id";--> statement-breakpoint
UPDATE "products" SET "position" = o.n FROM (SELECT "id", row_number() OVER () - 1 AS n FROM "products") o WHERE "products"."id" = o."id";--> statement-breakpoint
UPDATE "product_brokers" SET "position" = o.n FROM (SELECT "product_id", "broker_id", row_number() OVER (PARTITION BY "product_id") - 1 AS n FROM "product_brokers") o WHERE "product_brokers"."product_id" = o."product_id" AND "product_brokers"."broker_id" = o."broker_id";
