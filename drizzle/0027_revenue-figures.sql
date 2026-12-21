CREATE TABLE "revenue_archive_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"signed_up_at" timestamp with time zone,
	"deleted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revenue_archive_month" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"account_id" uuid NOT NULL,
	"source" text NOT NULL,
	"plan" text NOT NULL,
	"interval" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"finish" timestamp with time zone NOT NULL,
	"mrr_cents" integer,
	"upgraded_at" timestamp with time zone,
	"upgraded_from_plan" text,
	"upgraded_from_mrr_cents" integer,
	CONSTRAINT "revenue_archive_month_source_check" CHECK ("revenue_archive_month"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "revenue_archive_month_period_check" CHECK ("revenue_archive_month"."period_end" > "revenue_archive_month"."period_start")
);
--> statement-breakpoint
CREATE TABLE "revenue_archive_pack" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"account_id" uuid NOT NULL,
	"source" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"cents" bigint NOT NULL,
	"orders" integer NOT NULL,
	CONSTRAINT "revenue_archive_pack_source_check" CHECK ("revenue_archive_pack"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "revenue_archive_pack_orders_check" CHECK ("revenue_archive_pack"."orders" in (0, 1))
);
--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD COLUMN "interval" text;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD COLUMN "mrr_cents" integer;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD COLUMN "upgraded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD COLUMN "upgraded_from_plan" text;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD COLUMN "upgraded_from_mrr_cents" integer;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD COLUMN "price_cents" integer;--> statement-breakpoint
ALTER TABLE "revenue_archive_month" ADD CONSTRAINT "revenue_archive_month_account_id_revenue_archive_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."revenue_archive_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revenue_archive_pack" ADD CONSTRAINT "revenue_archive_pack_account_id_revenue_archive_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."revenue_archive_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "revenue_archive_account_signed_up_idx" ON "revenue_archive_account" USING btree ("signed_up_at");--> statement-breakpoint
CREATE INDEX "revenue_archive_month_account_period_idx" ON "revenue_archive_month" USING btree ("account_id","period_start");--> statement-breakpoint
CREATE INDEX "revenue_archive_month_source_idx" ON "revenue_archive_month" USING btree ("source","period_start");--> statement-breakpoint
CREATE INDEX "revenue_archive_pack_source_at_idx" ON "revenue_archive_pack" USING btree ("source","at");--> statement-breakpoint
CREATE INDEX "revenue_archive_pack_account_id_idx" ON "revenue_archive_pack" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "billing_allowance_user_period_idx" ON "billing_allowance" USING btree ("user_id","period_start");--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_mrr_check" CHECK ("billing_allowance"."mrr_cents" is null or "billing_allowance"."mrr_cents" >= 0);--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_interval_check" CHECK ("billing_allowance"."interval" is null or "billing_allowance"."interval" in ('month', 'year'));--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_upgrade_check" CHECK (("billing_allowance"."upgraded_at" is null) = ("billing_allowance"."upgraded_from_plan" is null) and ("billing_allowance"."upgraded_from_mrr_cents" is null or "billing_allowance"."upgraded_from_mrr_cents" >= 0));--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD CONSTRAINT "credit_pack_order_price_check" CHECK ("credit_pack_order"."price_cents" is null or "credit_pack_order"."price_cents" >= 0);