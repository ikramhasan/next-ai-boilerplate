CREATE TABLE "admin_verification" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"challenge" text,
	"challenge_expires_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"enrolment_confirmed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "admin_verification" ADD CONSTRAINT "admin_verification_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_verification" ADD CONSTRAINT "admin_verification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_verification_user_id_idx" ON "admin_verification" USING btree ("user_id");