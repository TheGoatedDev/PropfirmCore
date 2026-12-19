CREATE TABLE "pending_closes" (
	"trading_account_id" text NOT NULL,
	"position_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_closes_trading_account_id_position_id_pk" PRIMARY KEY("trading_account_id","position_id")
);
--> statement-breakpoint
ALTER TABLE "pending_closes" ADD CONSTRAINT "pending_closes_trading_account_id_trading_accounts_id_fk" FOREIGN KEY ("trading_account_id") REFERENCES "public"."trading_accounts"("id") ON DELETE no action ON UPDATE no action;