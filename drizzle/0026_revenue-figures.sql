ALTER TABLE "billing_allowance" ADD COLUMN "mrr_cents" integer;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD COLUMN "price_cents" integer;--> statement-breakpoint
CREATE INDEX "billing_allowance_user_period_idx" ON "billing_allowance" USING btree ("user_id","period_start");--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_mrr_check" CHECK ("billing_allowance"."mrr_cents" is null or "billing_allowance"."mrr_cents" >= 0);--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD CONSTRAINT "credit_pack_order_price_check" CHECK ("credit_pack_order"."price_cents" is null or "credit_pack_order"."price_cents" >= 0);