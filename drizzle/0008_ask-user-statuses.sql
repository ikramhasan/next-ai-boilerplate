ALTER TABLE "message" DROP CONSTRAINT "message_status_check";--> statement-breakpoint
ALTER TABLE "run" DROP CONSTRAINT "run_status_check";--> statement-breakpoint
ALTER TABLE "run" DROP CONSTRAINT "run_trigger_check";--> statement-breakpoint
ALTER TABLE "tool_call" DROP CONSTRAINT "tool_call_status_check";--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_status_check" CHECK ("message"."status" in ('streaming', 'completed', 'stopped', 'failed', 'refused', 'awaiting-approval', 'awaiting-input'));--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_status_check" CHECK ("run"."status" in ('running', 'completed', 'stopped', 'failed', 'refused', 'awaiting-approval', 'awaiting-input'));--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_trigger_check" CHECK ("run"."trigger" in ('submit', 'regenerate', 'approval', 'answer'));--> statement-breakpoint
ALTER TABLE "tool_call" ADD CONSTRAINT "tool_call_status_check" CHECK ("tool_call"."status" in ('input-available', 'awaiting-approval', 'awaiting-input', 'running', 'succeeded', 'failed', 'denied', 'unanswered'));