CREATE TABLE "memory" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"ref" text NOT NULL,
	"content" text NOT NULL,
	"token_estimate" integer NOT NULL,
	"source_chat_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_content_length_check" CHECK (char_length("memory"."content") between 1 and 500),
	CONSTRAINT "memory_ref_format_check" CHECK ("memory"."ref" ~ '^[a-z0-9]{6}$'),
	CONSTRAINT "memory_token_estimate_check" CHECK ("memory"."token_estimate" >= 0)
);
--> statement-breakpoint
ALTER TABLE "user_setting" ADD COLUMN "memory_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_source_chat_id_chat_id_fk" FOREIGN KEY ("source_chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memory_user_id_ref_key" ON "memory" USING btree ("user_id","ref");--> statement-breakpoint
CREATE INDEX "memory_user_id_created_at_ref_idx" ON "memory" USING btree ("user_id","created_at","ref");--> statement-breakpoint
CREATE INDEX "memory_source_chat_id_idx" ON "memory" USING btree ("source_chat_id");