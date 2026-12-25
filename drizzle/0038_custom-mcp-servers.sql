CREATE TABLE "mcp_call" (
	"tool_call_id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"percent" integer,
	"requests" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sealed_answers" text,
	"sealed_state" text,
	"task_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_server" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"header_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sealed_headers" text,
	"auth_mode" text DEFAULT 'user' NOT NULL,
	"client_id" text,
	"sealed_client_secret" text,
	"sealed_oauth" text,
	"signed_in" boolean DEFAULT false NOT NULL,
	"refreshing_until" timestamp with time zone,
	"wanted_scope" text,
	"status" text NOT NULL,
	"problem" text,
	"transport" text,
	"protocol" jsonb,
	"catalogue" jsonb NOT NULL,
	"tool_count" integer DEFAULT 0 NOT NULL,
	"stale_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_server_name_length_check" CHECK (char_length("mcp_server"."name") between 1 and 40),
	CONSTRAINT "mcp_server_status_check" CHECK ("mcp_server"."status" in ('ready', 'needs-sign-in', 'needs-client', 'failed')),
	CONSTRAINT "mcp_server_auth_mode_check" CHECK ("mcp_server"."auth_mode" in ('user', 'client'))
);
--> statement-breakpoint
CREATE TABLE "mcp_sign_in" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"sealed" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_tool_rule" (
	"server_id" uuid NOT NULL,
	"tool_name" text NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_tool_rule_pkey" PRIMARY KEY("server_id","tool_name")
);
--> statement-breakpoint
ALTER TABLE "mcp_call" ADD CONSTRAINT "mcp_call_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_call" ADD CONSTRAINT "mcp_call_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_call" ADD CONSTRAINT "mcp_call_server_id_mcp_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD CONSTRAINT "mcp_server_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_sign_in" ADD CONSTRAINT "mcp_sign_in_server_id_mcp_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_sign_in" ADD CONSTRAINT "mcp_sign_in_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_sign_in" ADD CONSTRAINT "mcp_sign_in_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tool_rule" ADD CONSTRAINT "mcp_tool_rule_server_id_mcp_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_call_user_id_idx" ON "mcp_call" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mcp_call_chat_id_idx" ON "mcp_call" USING btree ("chat_id");--> statement-breakpoint
CREATE INDEX "mcp_call_server_id_idx" ON "mcp_call" USING btree ("server_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_server_user_id_name_key" ON "mcp_server" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "mcp_sign_in_server_id_idx" ON "mcp_sign_in" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "mcp_sign_in_user_id_idx" ON "mcp_sign_in" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mcp_sign_in_session_id_idx" ON "mcp_sign_in" USING btree ("session_id");