CREATE TYPE "public"."kyc_error" AS ENUM('document_unreadable', 'document_expired', 'document_unsupported', 'selfie_mismatch', 'other');--> statement-breakpoint
CREATE TYPE "public"."kyc_status" AS ENUM('none', 'pending', 'requires_input', 'verified', 'rejected');--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_status" "kyc_status" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_provider" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_provider_ref" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_last_error" "kyc_error";--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "kyc_updated_at" timestamp with time zone;--> statement-breakpoint
-- Backfill before 0027 drops kyc_verified.
UPDATE "user" SET "kyc_status" = 'verified' WHERE "kyc_verified" = true;
