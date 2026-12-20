CREATE TABLE "credit_pack_order" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"checkout_id" text NOT NULL,
	"pack" text NOT NULL,
	"credit_micros" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"order_id" text,
	"transaction_id" text,
	"paid_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"checks" integer DEFAULT 0 NOT NULL,
	"refund_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_pack_order_source_check" CHECK ("credit_pack_order"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "credit_pack_order_status_check" CHECK ("credit_pack_order"."status" in ('pending', 'paid', 'abandoned')),
	CONSTRAINT "credit_pack_order_credits_check" CHECK ("credit_pack_order"."credit_micros" > 0),
	CONSTRAINT "credit_pack_order_paid_check" CHECK (("credit_pack_order"."status" = 'paid') = ("credit_pack_order"."paid_at" is not null and "credit_pack_order"."transaction_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "credit_grant" DROP CONSTRAINT "credit_grant_kind_check";--> statement-breakpoint
ALTER TABLE "billing_event" ADD COLUMN "checkout_id" text;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD COLUMN "pack_order_id" uuid;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD CONSTRAINT "credit_pack_order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_pack_order_source_checkout_id_key" ON "credit_pack_order" USING btree ("source","checkout_id");--> statement-breakpoint
CREATE INDEX "credit_pack_order_user_id_idx" ON "credit_pack_order" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "credit_pack_order_next_check_idx" ON "credit_pack_order" USING btree ("next_check_at") WHERE "credit_pack_order"."next_check_at" is not null;--> statement-breakpoint
CREATE INDEX "credit_pack_order_refund_check_idx" ON "credit_pack_order" USING btree ("refund_checked_at","paid_at") WHERE "credit_pack_order"."status" = 'paid';--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_pack_order_id_credit_pack_order_id_fk" FOREIGN KEY ("pack_order_id") REFERENCES "public"."credit_pack_order"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_pack_order_grant_key" ON "credit_grant" USING btree ("pack_order_id") WHERE "credit_grant"."kind" = 'credit_pack';--> statement-breakpoint
CREATE INDEX "credit_grant_pack_order_id_idx" ON "credit_grant" USING btree ("pack_order_id");--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_pack_order_check" CHECK (("credit_grant"."kind" in ('credit_pack', 'credit_pack_refund')) = ("credit_grant"."pack_order_id" is not null));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_pack_amount_check" CHECK (("credit_grant"."kind" <> 'credit_pack' or "credit_grant"."amount_micros" > 0) and ("credit_grant"."kind" <> 'credit_pack_refund' or "credit_grant"."amount_micros" < 0));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_kind_check" CHECK ("credit_grant"."kind" in ('signup', 'admin', 'subscription', 'subscription_topup', 'subscription_expiry', 'credit_pack', 'credit_pack_refund'));