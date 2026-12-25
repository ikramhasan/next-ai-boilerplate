CREATE TABLE "transcription" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attachment_id" uuid,
	"user_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"format" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"provider_file_id" text,
	"provider_job_id" text,
	"cleanup_due" boolean DEFAULT false NOT NULL,
	"duration_ms" integer,
	"silent" boolean DEFAULT false NOT NULL,
	"truncated" boolean DEFAULT false NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transcription_status_check" CHECK ("transcription"."status" in ('queued', 'sending', 'transcribing', 'completed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "upload_id" text;--> statement-breakpoint
ALTER TABLE "transcription" ADD CONSTRAINT "transcription_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcription" ADD CONSTRAINT "transcription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transcription_attachment_id_idx" ON "transcription" USING btree ("attachment_id","created_at");--> statement-breakpoint
CREATE INDEX "transcription_user_id_idx" ON "transcription" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transcription_one_live_key" ON "transcription" USING btree ("attachment_id") WHERE "transcription"."status" <> 'failed';--> statement-breakpoint
CREATE INDEX "transcription_due_idx" ON "transcription" USING btree ("lease_until") WHERE "transcription"."status" in ('queued', 'sending', 'transcribing') or "transcription"."cleanup_due";