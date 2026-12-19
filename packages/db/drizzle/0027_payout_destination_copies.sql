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
ALTER TABLE "payout_destination_copies" ADD CONSTRAINT "payout_destination_copies_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destination_copies" ADD CONSTRAINT "payout_destination_copies_destination_id_payout_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."payout_destinations"("id") ON DELETE no action ON UPDATE no action;