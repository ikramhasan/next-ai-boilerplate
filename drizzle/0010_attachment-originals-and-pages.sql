ALTER TABLE "attachment" ADD COLUMN "original_key" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "original_byte_size" bigint;--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "page_count" integer;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_original_key_key" UNIQUE("original_key");--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_original_check" CHECK (("attachment"."original_key" is null) = ("attachment"."original_byte_size" is null));--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_original_byte_size_check" CHECK ("attachment"."original_byte_size" is null or "attachment"."original_byte_size" > 0);--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_page_count_check" CHECK ("attachment"."page_count" is null or "attachment"."page_count" > 0);