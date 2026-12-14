CREATE TABLE "scheduled_task" (
	"name" text PRIMARY KEY NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"last_started_at" timestamp with time zone,
	"last_finished_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" DROP CONSTRAINT "account_provider_id_account_id_key";--> statement-breakpoint
ALTER TABLE "tool_call" DROP CONSTRAINT "tool_call_run_id_tool_call_id_key";--> statement-breakpoint
ALTER TABLE "model_price" DROP CONSTRAINT "model_price_provider_model_id_key";--> statement-breakpoint
ALTER TABLE "model_call" ALTER COLUMN "finished_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "status" text DEFAULT 'completed' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_call" ADD COLUMN "reasoning_ms" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "account_provider_id_account_id_key" ON "account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "model_call_created_at_idx" ON "model_call" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tool_call_run_id_tool_call_id_key" ON "tool_call" USING btree ("run_id","tool_call_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_price_provider_model_id_key" ON "model_price" USING btree ("provider","model_id");--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_status_check" CHECK ("model_call"."status" in ('started', 'completed', 'interrupted'));