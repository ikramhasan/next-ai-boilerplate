CREATE TABLE "connection_meter" (
	"composio_session_id" text PRIMARY KEY NOT NULL,
	"source" text DEFAULT 'composio' NOT NULL,
	"user_id" uuid,
	"run_id" text,
	"sandbox_used" boolean DEFAULT false NOT NULL,
	"active_until" timestamp with time zone NOT NULL,
	"metered_through" timestamp with time zone NOT NULL,
	"retry_at" timestamp with time zone,
	"sandbox_tokens_charged" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_meter_source_check" CHECK ("connection_meter"."source" in ('composio', 'mock'))
);
--> statement-breakpoint
ALTER TABLE "connection_meter" ADD CONSTRAINT "connection_meter_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_meter" ADD CONSTRAINT "connection_meter_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_meter_user_id_idx" ON "connection_meter" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "connection_meter_run_id_idx" ON "connection_meter" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "connection_meter_source_active_until_idx" ON "connection_meter" USING btree ("source","active_until");