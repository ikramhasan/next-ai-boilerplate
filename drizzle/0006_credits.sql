CREATE TABLE "credit_grant" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_micros" bigint NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_grant_kind_check" CHECK ("credit_grant"."kind" in ('signup', 'admin')),
	CONSTRAINT "credit_grant_signup_amount_check" CHECK ("credit_grant"."kind" <> 'signup' or "credit_grant"."amount_micros" >= 0)
);
--> statement-breakpoint
ALTER TABLE "model_call" DROP CONSTRAINT "model_call_run_id_run_id_fk";
--> statement-breakpoint
ALTER TABLE "model_call" ALTER COLUMN "run_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "credit_markup_bps" integer;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "signup_credit_micros" bigint;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "credit_markup_bps" integer;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "estimated_output_tokens" bigint;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "estimated_cost_nano_usd" bigint;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "credit_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "credit_micros" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "credit_exempt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_grant_user_id_amount_idx" ON "credit_grant" USING btree ("user_id","amount_micros");--> statement-breakpoint
CREATE INDEX "credit_grant_created_by_idx" ON "credit_grant" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_user_id_signup_key" ON "credit_grant" USING btree ("user_id") WHERE "credit_grant"."kind" = 'signup';--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_call_user_id_credit_micros_idx" ON "model_call" USING btree ("user_id","credit_micros");--> statement-breakpoint
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_credit_markup_bps_check" CHECK ("app_setting"."credit_markup_bps" is null or "app_setting"."credit_markup_bps" between 0 and 100000);--> statement-breakpoint
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_signup_credit_micros_check" CHECK ("app_setting"."signup_credit_micros" is null or "app_setting"."signup_credit_micros" >= 0);