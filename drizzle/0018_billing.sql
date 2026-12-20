CREATE TABLE "billing_allowance" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"cycle_start" timestamp with time zone NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"plan" text NOT NULL,
	"rate_micros" bigint NOT NULL,
	"granted_micros" bigint NOT NULL,
	"base_micros" bigint NOT NULL,
	"used_before_micros" bigint NOT NULL,
	"settled_at" timestamp with time zone,
	"expired_micros" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_allowance_period_check" CHECK ("billing_allowance"."period_end" > "billing_allowance"."period_start"),
	CONSTRAINT "billing_allowance_amounts_check" CHECK ("billing_allowance"."rate_micros" >= 0 and "billing_allowance"."granted_micros" >= 0 and "billing_allowance"."used_before_micros" >= 0),
	CONSTRAINT "billing_allowance_settled_check" CHECK (("billing_allowance"."settled_at" is null) = ("billing_allowance"."expired_micros" is null)),
	CONSTRAINT "billing_allowance_expired_check" CHECK ("billing_allowance"."expired_micros" is null or ("billing_allowance"."expired_micros" >= 0 and "billing_allowance"."expired_micros" <= "billing_allowance"."granted_micros"))
);
--> statement-breakpoint
CREATE TABLE "billing_event" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"source" text NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"subscription_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "billing_event_status_check" CHECK ("billing_event"."status" in ('pending', 'processed', 'ignored', 'failed')),
	CONSTRAINT "billing_event_attempts_check" CHECK ("billing_event"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "billing_subscription" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"subscription_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"product_id" text NOT NULL,
	"plan" text NOT NULL,
	"interval" text NOT NULL,
	"status" text NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"canceled_at" timestamp with time zone,
	"refunded_period_start" timestamp with time zone,
	"carry_micros" bigint DEFAULT 0 NOT NULL,
	"pending_plan" text,
	"pending_interval" text,
	"allowance_due_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_subscription_source_check" CHECK ("billing_subscription"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "billing_subscription_plan_check" CHECK ("billing_subscription"."plan" in ('plus', 'pro', 'max')),
	CONSTRAINT "billing_subscription_interval_check" CHECK ("billing_subscription"."interval" in ('month', 'year')),
	CONSTRAINT "billing_subscription_period_check" CHECK ("billing_subscription"."current_period_end" > "billing_subscription"."current_period_start"),
	CONSTRAINT "billing_subscription_carry_check" CHECK ("billing_subscription"."carry_micros" >= 0),
	CONSTRAINT "billing_subscription_pending_check" CHECK (("billing_subscription"."pending_plan" is null) = ("billing_subscription"."pending_interval" is null))
);
--> statement-breakpoint
ALTER TABLE "credit_grant" DROP CONSTRAINT "credit_grant_kind_check";--> statement-breakpoint
ALTER TABLE "credit_grant" ADD COLUMN "allowance_id" uuid;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_allowance" ADD CONSTRAINT "billing_allowance_subscription_id_billing_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."billing_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscription" ADD CONSTRAINT "billing_subscription_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_allowance_subscription_period_key" ON "billing_allowance" USING btree ("subscription_id","period_start");--> statement-breakpoint
CREATE INDEX "billing_allowance_user_open_idx" ON "billing_allowance" USING btree ("user_id","period_start") WHERE "billing_allowance"."settled_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_event_source_event_id_key" ON "billing_event" USING btree ("source","event_id");--> statement-breakpoint
CREATE INDEX "billing_event_pending_idx" ON "billing_event" USING btree ("next_attempt_at") WHERE "billing_event"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "billing_event_received_at_idx" ON "billing_event" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_subscription_source_subscription_id_key" ON "billing_subscription" USING btree ("source","subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_subscription_live_user_key" ON "billing_subscription" USING btree ("source","user_id") WHERE "billing_subscription"."status" in ('active', 'trialing', 'scheduled_cancel', 'past_due', 'unpaid', 'paused');--> statement-breakpoint
CREATE INDEX "billing_subscription_user_id_idx" ON "billing_subscription" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "billing_subscription_allowance_due_idx" ON "billing_subscription" USING btree ("allowance_due_at") WHERE "billing_subscription"."allowance_due_at" is not null;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_allowance_id_billing_allowance_id_fk" FOREIGN KEY ("allowance_id") REFERENCES "public"."billing_allowance"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_allowance_grant_key" ON "credit_grant" USING btree ("allowance_id") WHERE "credit_grant"."kind" = 'subscription';--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_allowance_expiry_key" ON "credit_grant" USING btree ("allowance_id") WHERE "credit_grant"."kind" = 'subscription_expiry';--> statement-breakpoint
CREATE INDEX "credit_grant_allowance_id_idx" ON "credit_grant" USING btree ("allowance_id");--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_subscription_amount_check" CHECK (("credit_grant"."kind" not in ('subscription', 'subscription_topup') or "credit_grant"."amount_micros" >= 0) and ("credit_grant"."kind" <> 'subscription_expiry' or "credit_grant"."amount_micros" <= 0));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_allowance_check" CHECK (("credit_grant"."kind" in ('subscription', 'subscription_topup', 'subscription_expiry')) = ("credit_grant"."allowance_id" is not null));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_kind_check" CHECK ("credit_grant"."kind" in ('signup', 'admin', 'subscription', 'subscription_topup', 'subscription_expiry'));