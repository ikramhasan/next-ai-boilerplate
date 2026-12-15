CREATE TABLE "tool_charge" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"run_id" text,
	"user_id" uuid,
	"charge_key" text NOT NULL,
	"tool_name" text NOT NULL,
	"operation" text NOT NULL,
	"units" integer NOT NULL,
	"price_per_thousand_nano_usd" bigint NOT NULL,
	"cost_nano_usd" bigint NOT NULL,
	"credit_markup_bps" integer NOT NULL,
	"credit_micros" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tool_charge_charge_key_key" UNIQUE("charge_key"),
	CONSTRAINT "tool_charge_units_check" CHECK ("tool_charge"."units" > 0)
);
--> statement-breakpoint
ALTER TABLE "tool_charge" ADD CONSTRAINT "tool_charge_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_charge" ADD CONSTRAINT "tool_charge_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tool_charge_run_id_idx" ON "tool_charge" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "tool_charge_user_id_credit_micros_idx" ON "tool_charge" USING btree ("user_id","credit_micros");--> statement-breakpoint
CREATE INDEX "tool_charge_user_id_created_at_cost_idx" ON "tool_charge" USING btree ("user_id","created_at","cost_nano_usd");--> statement-breakpoint
CREATE INDEX "tool_charge_created_at_user_id_cost_idx" ON "tool_charge" USING btree ("created_at","user_id","cost_nano_usd");--> statement-breakpoint
CREATE VIEW "public"."charge" AS (select 'model'::text as source, user_id, run_id, created_at, cost_nano_usd, credit_micros from "model_call" union all select 'tool'::text as source, user_id, run_id, created_at, cost_nano_usd, credit_micros from "tool_charge");