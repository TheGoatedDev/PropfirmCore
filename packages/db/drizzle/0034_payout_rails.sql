CREATE TYPE "public"."payout_destination_kind" AS ENUM('bank', 'crypto');--> statement-breakpoint
CREATE TYPE "public"."payout_rail" AS ENUM('webhook', 'wise', 'usdc');--> statement-breakpoint
ALTER TYPE "public"."payout_status" ADD VALUE 'sending' BEFORE 'rejected';--> statement-breakpoint
CREATE TABLE "payout_destination_copies" (
	"payout_id" text PRIMARY KEY NOT NULL,
	"destination_id" text NOT NULL,
	"kind" "payout_destination_kind" NOT NULL,
	"format" text NOT NULL,
	"holder_name" text NOT NULL,
	"label" text NOT NULL,
	"details" text NOT NULL,
	"provider_ref" text
);
--> statement-breakpoint
CREATE TABLE "payout_destinations" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" "payout_destination_kind" NOT NULL,
	"format" text NOT NULL,
	"holder_name" text NOT NULL,
	"label" text NOT NULL,
	"details" text NOT NULL,
	"provider_ref" text,
	"confirm_token_hash" text,
	"confirm_expires_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"usable_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_rail_credentials" (
	"rail" "payout_rail" PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_rail_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"payout_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"outcome" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "firm" ADD COLUMN "payout_settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "rail" "payout_rail";--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "provider_ref" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "attempt" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "sending_since" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "needs_attention" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_destination_copies" ADD CONSTRAINT "payout_destination_copies_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destination_copies" ADD CONSTRAINT "payout_destination_copies_destination_id_payout_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."payout_destinations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_rail_events" ADD CONSTRAINT "payout_rail_events_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payout_destinations_user_idx" ON "payout_destinations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payout_destinations_token_idx" ON "payout_destinations" USING btree ("confirm_token_hash");--> statement-breakpoint
CREATE INDEX "payouts_sending_idx" ON "payouts" USING btree ("status","sending_since");