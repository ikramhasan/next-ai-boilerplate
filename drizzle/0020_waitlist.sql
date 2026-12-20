CREATE TABLE "waitlist_entry" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" text NOT NULL,
	"locale" text NOT NULL,
	"invited_at" timestamp with time zone,
	"invited_by" uuid,
	"invite_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_entry_email_check" CHECK ("waitlist_entry"."email" = lower(btrim("waitlist_entry"."email")) and length("waitlist_entry"."email") between 3 and 254),
	CONSTRAINT "waitlist_entry_invited_check" CHECK (("waitlist_entry"."invited_at" is null) = ("waitlist_entry"."invite_token_hash" is null))
);
--> statement-breakpoint
ALTER TABLE "waitlist_entry" ADD CONSTRAINT "waitlist_entry_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "waitlist_entry_email_key" ON "waitlist_entry" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "waitlist_entry_invite_token_hash_key" ON "waitlist_entry" USING btree ("invite_token_hash");--> statement-breakpoint
CREATE INDEX "waitlist_entry_created_at_idx" ON "waitlist_entry" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "waitlist_entry_invited_at_idx" ON "waitlist_entry" USING btree ("invited_at");--> statement-breakpoint
CREATE INDEX "waitlist_entry_invited_by_idx" ON "waitlist_entry" USING btree ("invited_by");