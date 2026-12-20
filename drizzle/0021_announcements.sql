CREATE TABLE "announcement" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"messages" jsonb NOT NULL,
	"link_url" text,
	"tone" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	CONSTRAINT "announcement_tone_check" CHECK ("announcement"."tone" in ('info', 'warning'))
);
--> statement-breakpoint
CREATE TABLE "announcement_dismissal" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"announcement_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "announcement" ADD CONSTRAINT "announcement_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement" ADD CONSTRAINT "announcement_ended_by_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_dismissal" ADD CONSTRAINT "announcement_dismissal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_dismissal" ADD CONSTRAINT "announcement_dismissal_announcement_id_announcement_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "announcement_one_live_key" ON "announcement" USING btree (("ended_at" is null)) WHERE "announcement"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "announcement_published_at_idx" ON "announcement" USING btree ("published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "announcement_dismissal_user_id_announcement_id_key" ON "announcement_dismissal" USING btree ("user_id","announcement_id");--> statement-breakpoint
CREATE INDEX "announcement_dismissal_announcement_id_idx" ON "announcement_dismissal" USING btree ("announcement_id");