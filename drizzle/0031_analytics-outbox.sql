CREATE TABLE "analytics_outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" text NOT NULL,
	"distinct_id" text NOT NULL,
	"event" text,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analytics_outbox_kind_check" CHECK ("analytics_outbox"."kind" in ('event', 'delete-person')),
	CONSTRAINT "analytics_outbox_event_check" CHECK (("analytics_outbox"."kind" = 'event') = ("analytics_outbox"."event" is not null))
);
--> statement-breakpoint
CREATE INDEX "analytics_outbox_next_attempt_idx" ON "analytics_outbox" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX "analytics_outbox_distinct_id_idx" ON "analytics_outbox" USING btree ("distinct_id");--> statement-breakpoint
-- Deleting an account deletes its person at the analytics provider too,
-- whatever deletes it (Better Auth, a script): the request is queued in the
-- same transaction, and what was still waiting to be sent about the user is
-- dropped. An hour later, so that events already on their way when the
-- account went cannot create the person again.
CREATE FUNCTION "analytics_forget_user"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	DELETE FROM "analytics_outbox" WHERE "distinct_id" = OLD."id"::text;
	INSERT INTO "analytics_outbox" ("kind", "distinct_id", "next_attempt_at")
	VALUES ('delete-person', OLD."id"::text, now() + interval '1 hour');
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "user_analytics_forget_trigger"
AFTER DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "analytics_forget_user"();
