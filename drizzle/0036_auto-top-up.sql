CREATE TABLE "auto_top_up" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"enabled" boolean NOT NULL,
	"off_reason" text,
	"pack" text NOT NULL,
	"price_cents" integer NOT NULL,
	"credit_micros" bigint NOT NULL,
	"threshold_micros" bigint NOT NULL,
	"monthly_limit_cents" integer NOT NULL,
	"customer_id" text,
	"card_key" uuid,
	"consent_id" text,
	"last_price_cents" integer DEFAULT 0 NOT NULL,
	"last_paid_cents" integer DEFAULT 0 NOT NULL,
	"hold_until" timestamp with time zone,
	"notice_due_at" timestamp with time zone,
	"switched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auto_top_up_source_check" CHECK ("auto_top_up"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "auto_top_up_off_reason_check" CHECK ("auto_top_up"."off_reason" in ('user', 'plan', 'declined', 'card', 'price', 'refunded', 'disputed', 'unknown') and not "auto_top_up"."enabled" or "auto_top_up"."off_reason" is null and "auto_top_up"."enabled"),
	CONSTRAINT "auto_top_up_card_check" CHECK ((not "auto_top_up"."enabled" or "auto_top_up"."customer_id" is not null) and ("auto_top_up"."customer_id" is null) = ("auto_top_up"."card_key" is null)),
	CONSTRAINT "auto_top_up_amounts_check" CHECK ("auto_top_up"."price_cents" > 0 and "auto_top_up"."credit_micros" > 0 and "auto_top_up"."threshold_micros" > 0 and "auto_top_up"."monthly_limit_cents" >= "auto_top_up"."price_cents")
);
--> statement-breakpoint
CREATE TABLE "auto_top_up_charge" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"card_key" uuid NOT NULL,
	"customer_id" text NOT NULL,
	"product_id" text NOT NULL,
	"consent_id" text,
	"pack" text NOT NULL,
	"price_cents" integer NOT NULL,
	"credit_micros" bigint NOT NULL,
	"expected_cents" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"sends" integer DEFAULT 1 NOT NULL,
	"charge_id" text,
	"checkout_id" text,
	"paid_cents" integer,
	"failure" text,
	"next_check_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"notice_due_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auto_top_up_charge_source_check" CHECK ("auto_top_up_charge"."source" in ('live', 'test', 'mock')),
	CONSTRAINT "auto_top_up_charge_status_check" CHECK ("auto_top_up_charge"."status" in ('open', 'paid', 'failed', 'unknown')),
	CONSTRAINT "auto_top_up_charge_settled_check" CHECK (("auto_top_up_charge"."status" = 'open') = ("auto_top_up_charge"."settled_at" is null) and ("auto_top_up_charge"."status" = 'open') = ("auto_top_up_charge"."next_check_at" is not null) and ("auto_top_up_charge"."status" = 'paid') = ("auto_top_up_charge"."paid_cents" is not null)),
	CONSTRAINT "auto_top_up_charge_amounts_check" CHECK ("auto_top_up_charge"."price_cents" > 0 and "auto_top_up_charge"."credit_micros" > 0 and "auto_top_up_charge"."expected_cents" >= "auto_top_up_charge"."price_cents" and "auto_top_up_charge"."sends" > 0)
);
--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD COLUMN "top_up_threshold_micros" bigint;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD COLUMN "top_up_monthly_limit_cents" integer;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD COLUMN "auto_charge_id" uuid;--> statement-breakpoint
ALTER TABLE "auto_top_up" ADD CONSTRAINT "auto_top_up_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_top_up_charge" ADD CONSTRAINT "auto_top_up_charge_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auto_top_up_source_user_id_key" ON "auto_top_up" USING btree ("source","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auto_top_up_source_customer_id_key" ON "auto_top_up" USING btree ("source","customer_id");--> statement-breakpoint
CREATE INDEX "auto_top_up_user_id_idx" ON "auto_top_up" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auto_top_up_notice_due_idx" ON "auto_top_up" USING btree ("notice_due_at") WHERE "auto_top_up"."notice_due_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "auto_top_up_charge_open_key" ON "auto_top_up_charge" USING btree ("source","user_id") WHERE "auto_top_up_charge"."status" = 'open';--> statement-breakpoint
CREATE INDEX "auto_top_up_charge_user_settled_idx" ON "auto_top_up_charge" USING btree ("user_id","settled_at");--> statement-breakpoint
CREATE INDEX "auto_top_up_charge_customer_idx" ON "auto_top_up_charge" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "auto_top_up_charge_next_check_idx" ON "auto_top_up_charge" USING btree ("next_check_at") WHERE "auto_top_up_charge"."next_check_at" is not null;--> statement-breakpoint
CREATE INDEX "auto_top_up_charge_notice_due_idx" ON "auto_top_up_charge" USING btree ("notice_due_at") WHERE "auto_top_up_charge"."notice_due_at" is not null;--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD CONSTRAINT "credit_pack_order_auto_charge_id_auto_top_up_charge_id_fk" FOREIGN KEY ("auto_charge_id") REFERENCES "public"."auto_top_up_charge"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_pack_order_auto_charge_id_key" ON "credit_pack_order" USING btree ("auto_charge_id");--> statement-breakpoint
ALTER TABLE "credit_pack_order" ADD CONSTRAINT "credit_pack_order_top_up_check" CHECK (("credit_pack_order"."top_up_threshold_micros" is null) = ("credit_pack_order"."top_up_monthly_limit_cents" is null));