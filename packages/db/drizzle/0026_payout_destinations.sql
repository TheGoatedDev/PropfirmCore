CREATE TYPE "public"."payout_destination_kind" AS ENUM('bank', 'crypto');--> statement-breakpoint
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
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payout_destinations_user_idx" ON "payout_destinations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payout_destinations_token_idx" ON "payout_destinations" USING btree ("confirm_token_hash");