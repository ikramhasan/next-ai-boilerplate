CREATE TABLE "plan_cancellation" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"interval" text NOT NULL,
	"reasons" text[] DEFAULT '{}' NOT NULL,
	"comment" text,
	"resumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_cancellation_plan_check" CHECK ("plan_cancellation"."plan" in ('plus', 'pro', 'max')),
	CONSTRAINT "plan_cancellation_interval_check" CHECK ("plan_cancellation"."interval" in ('month', 'year')),
	CONSTRAINT "plan_cancellation_reasons_check" CHECK ("plan_cancellation"."reasons" <@ array['price', 'unused', 'quality', 'features', 'reliability', 'usability']::text[]),
	CONSTRAINT "plan_cancellation_comment_length_check" CHECK ("plan_cancellation"."comment" is null or char_length("plan_cancellation"."comment") between 1 and 1000),
	CONSTRAINT "plan_cancellation_answered_check" CHECK (cardinality("plan_cancellation"."reasons") > 0 or "plan_cancellation"."comment" is not null)
);
--> statement-breakpoint
ALTER TABLE "plan_cancellation" ADD CONSTRAINT "plan_cancellation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_cancellation" ADD CONSTRAINT "plan_cancellation_subscription_id_billing_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."billing_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_cancellation_in_force_key" ON "plan_cancellation" USING btree ("subscription_id") WHERE "plan_cancellation"."resumed_at" is null;--> statement-breakpoint
CREATE INDEX "plan_cancellation_subscription_id_idx" ON "plan_cancellation" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "plan_cancellation_user_id_idx" ON "plan_cancellation" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "plan_cancellation_created_at_id_idx" ON "plan_cancellation" USING btree ("created_at","id");