CREATE TYPE "public"."payout_rail" AS ENUM('webhook', 'wise', 'usdc');--> statement-breakpoint
ALTER TYPE "public"."payout_status" ADD VALUE 'sending' BEFORE 'rejected';--> statement-breakpoint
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
ALTER TABLE "payouts" ADD COLUMN "rail" "payout_rail";--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "provider_ref" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "attempt" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "sending_since" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "needs_attention" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_rail_events" ADD CONSTRAINT "payout_rail_events_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payouts_sending_idx" ON "payouts" USING btree ("status","sending_since");