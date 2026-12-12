ALTER TABLE "brokers" ADD COLUMN "bridge_key_previous" text;--> statement-breakpoint
ALTER TABLE "brokers" ADD COLUMN "bridge_key_previous_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "brokers" ADD COLUMN "bridge_failure_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "brokers" ADD COLUMN "bridge_disabled_at" timestamp with time zone;