ALTER TABLE "user" ADD COLUMN "referred_by_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referred_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_referred_by_id_user_id_fk" FOREIGN KEY ("referred_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_referred_by_idx" ON "user" USING btree ("referred_by_id","referred_at");