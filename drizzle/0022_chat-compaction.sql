CREATE TABLE "chat_compaction" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"chat_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"run_id" text NOT NULL,
	"model_id" text NOT NULL,
	"summary" text NOT NULL,
	"signature" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_compaction" ADD CONSTRAINT "chat_compaction_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_compaction" ADD CONSTRAINT "chat_compaction_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_compaction_message_id_key" ON "chat_compaction" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "chat_compaction_chat_id_idx" ON "chat_compaction" USING btree ("chat_id");