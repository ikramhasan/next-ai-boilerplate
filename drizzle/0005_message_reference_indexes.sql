CREATE INDEX "chat_selected_leaf_id_idx" ON "chat" USING btree ("selected_leaf_id");--> statement-breakpoint
CREATE INDEX "chat_active_message_id_idx" ON "chat" USING btree ("active_message_id");--> statement-breakpoint
CREATE INDEX "run_assistant_message_id_idx" ON "run" USING btree ("assistant_message_id");--> statement-breakpoint
CREATE INDEX "run_user_message_id_idx" ON "run" USING btree ("user_message_id");