CREATE TABLE "referral" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"referrer_id" uuid,
	"invitee_id" uuid,
	"status" text DEFAULT 'joined' NOT NULL,
	"referrer_reward_micros" bigint NOT NULL,
	"invitee_reward_micros" bigint NOT NULL,
	"hold_days" integer NOT NULL,
	"confirmed_at" timestamp with time zone,
	"subscription_id" uuid,
	"payment_id" text,
	"paid_interval" text,
	"paid_period_start" timestamp with time zone,
	"paid_period_end" timestamp with time zone,
	"converted_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"rewarded_at" timestamp with time zone,
	"flags" text[] DEFAULT '{}' NOT NULL,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_invitee_id_key" UNIQUE("invitee_id"),
	CONSTRAINT "referral_status_check" CHECK ("referral"."status" in ('joined', 'held', 'review', 'rewarded', 'void')),
	CONSTRAINT "referral_terms_check" CHECK ("referral"."referrer_reward_micros" >= 0 and "referral"."invitee_reward_micros" >= 0 and "referral"."hold_days" >= 0),
	CONSTRAINT "referral_converted_check" CHECK ("referral"."status" = 'joined' or "referral"."converted_at" is not null or "referral"."status" = 'void'),
	CONSTRAINT "referral_not_self_check" CHECK ("referral"."referrer_id" <> "referral"."invitee_id")
);
--> statement-breakpoint
CREATE TABLE "referral_code" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_code_code_key" UNIQUE("code"),
	CONSTRAINT "referral_code_code_check" CHECK ("referral_code"."code" ~ '^[2-9A-Z]{8}$')
);
--> statement-breakpoint
CREATE TABLE "referral_day" (
	"day" date PRIMARY KEY NOT NULL,
	"opened" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_invite" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"email" text NOT NULL,
	"mailbox" text NOT NULL,
	"joined_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "credit_grant" DROP CONSTRAINT "credit_grant_kind_check";--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "referrals_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "referrer_reward_micros" bigint;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "invitee_reward_micros" bigint;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "referral_hold_days" integer;--> statement-breakpoint
ALTER TABLE "app_setting" ADD COLUMN "referral_monthly_cap" integer;--> statement-breakpoint
ALTER TABLE "billing_event" ADD COLUMN "transaction_id" text;--> statement-breakpoint
ALTER TABLE "credit_grant" ADD COLUMN "referral_id" uuid;--> statement-breakpoint
ALTER TABLE "waitlist_entry" ADD COLUMN "referral_code" text;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_referrer_id_user_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral" ADD CONSTRAINT "referral_invitee_id_user_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_code" ADD CONSTRAINT "referral_code_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_invite" ADD CONSTRAINT "referral_invite_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "referral_due_at_idx" ON "referral" USING btree ("due_at") WHERE "referral"."status" = 'held';--> statement-breakpoint
CREATE INDEX "referral_status_created_at_idx" ON "referral" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "referral_referrer_id_created_at_idx" ON "referral" USING btree ("referrer_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_invite_user_id_mailbox_key" ON "referral_invite" USING btree ("user_id","mailbox");--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_referral_id_referral_id_fk" FOREIGN KEY ("referral_id") REFERENCES "public"."referral"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_grant_referral_key" ON "credit_grant" USING btree ("referral_id","user_id","kind") WHERE "credit_grant"."referral_id" is not null;--> statement-breakpoint
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_referral_check" CHECK (coalesce("app_setting"."referrer_reward_micros", 0) >= 0 and coalesce("app_setting"."invitee_reward_micros", 0) >= 0 and coalesce("app_setting"."referral_hold_days", 0) >= 0 and coalesce("app_setting"."referral_monthly_cap", 0) >= 0);--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_referral_check" CHECK (("credit_grant"."kind" in ('referral', 'referral_refund')) = ("credit_grant"."referral_id" is not null) and ("credit_grant"."kind" <> 'referral' or "credit_grant"."amount_micros" > 0) and ("credit_grant"."kind" <> 'referral_refund' or "credit_grant"."amount_micros" < 0));--> statement-breakpoint
ALTER TABLE "credit_grant" ADD CONSTRAINT "credit_grant_kind_check" CHECK ("credit_grant"."kind" in ('signup', 'admin', 'subscription', 'subscription_topup', 'subscription_expiry', 'credit_pack', 'credit_pack_refund', 'referral', 'referral_refund'));