CREATE TABLE "branch_attachment" (
	"attachment_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	CONSTRAINT "branch_attachment_pkey" PRIMARY KEY("attachment_id","chat_id")
);
--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "branched_from_chat_id" uuid;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "branched_from_message_id" uuid;--> statement-breakpoint
ALTER TABLE "branch_attachment" ADD CONSTRAINT "branch_attachment_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_attachment" ADD CONSTRAINT "branch_attachment_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_attachment" ADD CONSTRAINT "branch_attachment_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_attachment_chat_id_idx" ON "branch_attachment" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "branch_attachment_message_id_idx" ON "branch_attachment" USING btree ("message_id");--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_branched_from_chat_id_fkey" FOREIGN KEY ("branched_from_chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_branched_from_chat_id_idx" ON "chat" USING btree ("branched_from_chat_id");