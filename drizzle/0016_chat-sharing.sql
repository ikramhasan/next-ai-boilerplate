CREATE TABLE "chat_share" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"leaf_message_id" uuid NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"snapshot_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_share_recipient" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"share_id" uuid NOT NULL,
	"email" text NOT NULL,
	"emailed_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_share_recipient_email_lower_check" CHECK ("chat_share_recipient"."email" = lower("chat_share_recipient"."email"))
);
--> statement-breakpoint
ALTER TABLE "chat_share" ADD CONSTRAINT "chat_share_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_share" ADD CONSTRAINT "chat_share_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_share" ADD CONSTRAINT "chat_share_leaf_message_id_fkey" FOREIGN KEY ("leaf_message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_share_recipient" ADD CONSTRAINT "chat_share_recipient_share_id_fkey" FOREIGN KEY ("share_id") REFERENCES "public"."chat_share"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_share_chat_id_key" ON "chat_share" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "chat_share_user_id_idx" ON "chat_share" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "chat_share_leaf_message_id_idx" ON "chat_share" USING btree ("leaf_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_share_recipient_share_id_email_key" ON "chat_share_recipient" USING btree ("share_id","email");--> statement-breakpoint
CREATE INDEX "chat_share_recipient_email_idx" ON "chat_share_recipient" USING btree ("email");