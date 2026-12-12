CREATE TABLE "apikey" (
	"id" text PRIMARY KEY NOT NULL,
	"config_id" text DEFAULT 'default' NOT NULL,
	"name" text,
	"start" text,
	"reference_id" text NOT NULL,
	"prefix" text,
	"key" text NOT NULL,
	"refill_interval" integer,
	"refill_amount" integer,
	"last_refill_at" timestamp,
	"enabled" boolean DEFAULT true,
	"rate_limit_enabled" boolean DEFAULT false,
	"rate_limit_time_window" integer,
	"rate_limit_max" integer,
	"request_count" integer DEFAULT 0,
	"remaining" integer,
	"last_request" timestamp,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"permissions" text,
	"metadata" text
);
--> statement-breakpoint
-- Existing Ingest keys move over: hex SHA-256 becomes the plugin's base64url SHA-256 of the same key.
INSERT INTO "apikey" ("id", "reference_id", "name", "key", "prefix")
SELECT 'migrated-' || "id", "id", 'ingest', rtrim(translate(encode(decode("ingest_key_hash", 'hex'), 'base64'), '+/', '-_'), '='), 'pfc_ik_'
FROM "brokers" WHERE "ingest_key_hash" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "brokers" DROP CONSTRAINT "brokers_ingest_key_hash_unique";--> statement-breakpoint
CREATE INDEX "apikey_config_id_idx" ON "apikey" USING btree ("config_id");--> statement-breakpoint
CREATE INDEX "apikey_reference_id_idx" ON "apikey" USING btree ("reference_id");--> statement-breakpoint
CREATE UNIQUE INDEX "apikey_key_idx" ON "apikey" USING btree ("key");--> statement-breakpoint
ALTER TABLE "brokers" DROP COLUMN "ingest_key_hash";