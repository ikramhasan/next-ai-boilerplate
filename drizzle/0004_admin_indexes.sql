CREATE INDEX "model_call_user_id_created_at_cost_idx" ON "model_call" USING btree ("user_id","created_at","cost_nano_usd","total_tokens");--> statement-breakpoint
CREATE INDEX "model_call_created_at_user_id_cost_idx" ON "model_call" USING btree ("created_at","user_id","cost_nano_usd","total_tokens");--> statement-breakpoint
CREATE INDEX "run_started_at_user_id_status_idx" ON "run" USING btree ("started_at","user_id","status");--> statement-breakpoint
DROP INDEX "model_call_user_id_created_at_idx";--> statement-breakpoint
DROP INDEX "model_call_created_at_idx";
