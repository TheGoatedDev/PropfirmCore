CREATE TYPE "public"."commission_entry_kind" AS ENUM('commission', 'clawback', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."commission_status" AS ENUM('accrued', 'held', 'reversed');--> statement-breakpoint
CREATE TABLE "affiliates" (
	"user_id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"disabled_at" timestamp with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliates_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "commission_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"kind" "commission_entry_kind" NOT NULL,
	"status" "commission_status",
	"amount" double precision NOT NULL,
	"currency" text NOT NULL,
	"rate" double precision,
	"payment_id" text,
	"note" text,
	"staff_id" text,
	"payout_id" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commission_payouts" (
	"id" text PRIMARY KEY NOT NULL,
	"affiliate_id" text NOT NULL,
	"amount" double precision NOT NULL,
	"currency" text NOT NULL,
	"staff_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referred_by_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referred_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "brokers" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "firm" ADD COLUMN "affiliates_rate" double precision DEFAULT 0.1 NOT NULL;--> statement-breakpoint
ALTER TABLE "firm" ADD COLUMN "affiliates_cookie_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "firm" ADD COLUMN "affiliates_window_months" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_brokers" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "affiliate_rate" double precision;--> statement-breakpoint
ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_affiliate_id_affiliates_user_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_payout_id_commission_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."commission_payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_affiliate_id_affiliates_user_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliates"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commission_entries_payment_kind_idx" ON "commission_entries" USING btree ("payment_id","kind");--> statement-breakpoint
CREATE INDEX "commission_entries_affiliate_idx" ON "commission_entries" USING btree ("affiliate_id","created_at","id");--> statement-breakpoint
CREATE INDEX "commission_payouts_affiliate_idx" ON "commission_payouts" USING btree ("affiliate_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_referred_by_id_user_id_fk" FOREIGN KEY ("referred_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_referred_by_idx" ON "user" USING btree ("referred_by_id","referred_at");--> statement-breakpoint
-- Keep the order rows are read in today (scan order) until the next save.
UPDATE "brokers" SET "position" = o.n FROM (SELECT "id", row_number() OVER () - 1 AS n FROM "brokers") o WHERE "brokers"."id" = o."id";--> statement-breakpoint
UPDATE "products" SET "position" = o.n FROM (SELECT "id", row_number() OVER () - 1 AS n FROM "products") o WHERE "products"."id" = o."id";--> statement-breakpoint
UPDATE "product_brokers" SET "position" = o.n FROM (SELECT "product_id", "broker_id", row_number() OVER (PARTITION BY "product_id") - 1 AS n FROM "product_brokers") o WHERE "product_brokers"."product_id" = o."product_id" AND "product_brokers"."broker_id" = o."broker_id";
