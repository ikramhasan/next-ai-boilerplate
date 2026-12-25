CREATE TABLE "gift" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"credit_micros" bigint NOT NULL,
	"code_count" integer NOT NULL,
	"uses_per_code" integer NOT NULL,
	"expires_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "gift_credit_check" CHECK ("gift"."credit_micros" between 1 and 10000000000),
	CONSTRAINT "gift_shape_check" CHECK (("gift"."code_count" = 1 and "gift"."uses_per_code" between 1 and 100000) or ("gift"."uses_per_code" = 1 and "gift"."code_count" between 1 and 500))
);
--> statement-breakpoint
CREATE TABLE "gift_claim" (
	"gift_id" uuid NOT NULL,
	"mailbox_hash" text NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_claim_pkey" PRIMARY KEY("gift_id","mailbox_hash")
);
--> statement-breakpoint
CREATE TABLE "gift_code" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"gift_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"hint" text NOT NULL,
	"max_uses" integer NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "gift_code_code_hash_key" UNIQUE("code_hash"),
	CONSTRAINT "gift_code_uses_check" CHECK ("gift_code"."uses" between 0 and "gift_code"."max_uses")
);
--> statement-breakpoint
ALTER TABLE "credit_grant" DROP CONSTRAINT "credit_grant_kind_check";--> statement-breakpoint
ALTER TABLE "credit_grant" ADD COLUMN "gift_id" uuid;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD COLUMN "gift_code_id" uuid;--> statement-breakpoint
ALTER TABLE "gift" ADD CONSTRAINT "gift_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_claim" ADD CONSTRAINT "gift_claim_gift_id_gift_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gift"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_code" ADD CONSTRAINT "gift_code_gift_id_gift_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gift"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_created_at_idx" ON "gift" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "gift_created_by_idx" ON "gift" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "gift_code_gift_id_idx" ON "gift_code" USING btree ("gift_id");--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_gift_id_gift_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gift"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_gift_code_id_gift_code_id_fk" FOREIGN KEY ("gift_code_id") REFERENCES "public"."gift_code"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_gift_key" ON "credit_grant" USING btree ("gift_id","user_id") WHERE "credit_grant"."gift_id" is not null;--> statement-breakpoint
CREATE INDEX "credit_grant_gift_code_id_idx" ON "credit_grant" USING btree ("gift_code_id") WHERE "credit_grant"."gift_code_id" is not null;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_gift_check" CHECK (("credit_grant"."kind" = 'gift') = ("credit_grant"."gift_id" is not null) and ("credit_grant"."kind" = 'gift') = ("credit_grant"."gift_code_id" is not null) and ("credit_grant"."kind" <> 'gift' or "credit_grant"."amount_micros" > 0));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_kind_check" CHECK ("credit_grant"."kind" in ('signup', 'admin', 'subscription', 'subscription_topup', 'subscription_expiry', 'credit_pack', 'credit_pack_refund', 'referral', 'referral_refund', 'gift'));