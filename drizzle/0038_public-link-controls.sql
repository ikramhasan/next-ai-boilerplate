CREATE TABLE "share_report" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"chat_id" uuid NOT NULL,
	"leaf_message_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolution" text,
	CONSTRAINT "share_report_reason_check" CHECK ("share_report"."reason" in ('harmful', 'harassment', 'sexual', 'private', 'scam', 'other')),
	CONSTRAINT "share_report_note_check" CHECK (length("share_report"."note") between 1 and 500),
	CONSTRAINT "share_report_resolved_check" CHECK (("share_report"."resolved_at" is null) = ("share_report"."resolution" is null) and ("share_report"."resolution" is null or "share_report"."resolution" in ('removed', 'dismissed')))
);
--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "public_links_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_share" ADD COLUMN "taken_down_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "share_report" ADD CONSTRAINT "share_report_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "share_report_chat_id_idx" ON "share_report" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "share_report_open_idx" ON "share_report" USING btree ("chat_id","created_at") WHERE "share_report"."resolved_at" is null;