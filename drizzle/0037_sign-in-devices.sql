CREATE TABLE "sign_in_device" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text,
	"browser" text,
	"os" text,
	"locale" text,
	"alert_id" uuid,
	"alert_tried_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"last_sign_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sign_in_device_token_hash_key" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "devices_known_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sign_in_device" ADD CONSTRAINT "sign_in_device_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_device_user_id_idx" ON "sign_in_device" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sign_in_device_alert_id_idx" ON "sign_in_device" USING btree ("alert_id");--> statement-breakpoint
CREATE INDEX "sign_in_device_unsettled_idx" ON "sign_in_device" USING btree ("user_id") WHERE "sign_in_device"."settled_at" is null;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_device_id_sign_in_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."sign_in_device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_device_id_idx" ON "session" USING btree ("device_id");