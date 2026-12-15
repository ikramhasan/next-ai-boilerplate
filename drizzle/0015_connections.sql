CREATE TABLE "connection_session" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid,
	"source" text DEFAULT 'composio' NOT NULL,
	"composio_session_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_session_source_check" CHECK ("connection_session"."source" in ('composio', 'mock'))
);
--> statement-breakpoint
CREATE TABLE "connection_tool" (
	"source" text DEFAULT 'composio' NOT NULL,
	"slug" text NOT NULL,
	"toolkit_slug" text NOT NULL,
	"name" text NOT NULL,
	"read_only" boolean NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_tool_pkey" PRIMARY KEY("source","slug"),
	CONSTRAINT "connection_tool_source_check" CHECK ("connection_tool"."source" in ('composio', 'mock'))
);
--> statement-breakpoint
CREATE TABLE "connection_toolkit" (
	"source" text DEFAULT 'composio' NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"logo_url" text,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"auth_kind" text NOT NULL,
	"tools_count" integer DEFAULT 0 NOT NULL,
	"usage_rank" integer NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_toolkit_pkey" PRIMARY KEY("source","slug"),
	CONSTRAINT "connection_toolkit_auth_kind_check" CHECK ("connection_toolkit"."auth_kind" in ('managed', 'credentials', 'none', 'unavailable')),
	CONSTRAINT "connection_toolkit_source_check" CHECK ("connection_toolkit"."source" in ('composio', 'mock'))
);
--> statement-breakpoint
CREATE TABLE "user_setting" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"tool_permission_mode" text DEFAULT 'ask' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_setting_tool_permission_mode_check" CHECK ("user_setting"."tool_permission_mode" in ('ask', 'bypass'))
);
--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "permission_mode" text DEFAULT 'ask' NOT NULL;--> statement-breakpoint
ALTER TABLE "connection_session" ADD CONSTRAINT "connection_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_session" ADD CONSTRAINT "connection_session_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_setting" ADD CONSTRAINT "user_setting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_session_user_id_idx" ON "connection_session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_session_chat_id_source_key" ON "connection_session" USING btree ("chat_id","source") WHERE "connection_session"."chat_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "connection_session_user_id_source_account_key" ON "connection_session" USING btree ("user_id","source") WHERE "connection_session"."chat_id" is null;--> statement-breakpoint
CREATE INDEX "connection_toolkit_source_auth_kind_usage_rank_idx" ON "connection_toolkit" USING btree ("source","auth_kind","usage_rank");--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_permission_mode_check" CHECK ("run"."permission_mode" in ('ask', 'bypass'));