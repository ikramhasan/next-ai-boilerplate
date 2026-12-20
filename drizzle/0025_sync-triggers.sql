-- The local replica's change feed (src/db/schema/sync.ts, src/lib/sync/).
--
-- Every change to a chat, its messages, its ratings or its share gives the
-- owner's next version to the chat's `sync_state` row. Browsers pull
-- everything above the version they last saw, so a version must never be
-- handed out before a smaller one of the same user is visible: the bump
-- takes the user's `sync_cursor` row lock, held to commit, so versions are
-- in commit order.
--
-- Every trigger is a CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED,
-- and that is essential, not style. A deferred trigger runs at commit,
-- after the transaction has taken every business row lock it will take, so
-- the per-user cursor lock is always the last lock a transaction asks for.
-- An inline trigger would take it in the middle: a turn's final save
-- updates `message` (cursor locked by the message trigger) and then `chat`
-- (waits for the chat row), while a concurrent `markChatRead` holds the
-- chat row and waits for the cursor: a deadlock. Taken last, whoever holds
-- the cursor needs nothing else the other holds. Nothing may SET
-- CONSTRAINTS these triggers IMMEDIATE.
--
-- Created before the backfill: creating them locks the tables against
-- writes until this migration commits, so the backfill (a fresh snapshot
-- in READ COMMITTED) sees every chat, and every later change fires them.

LOCK TABLE "chat", "message", "message_feedback", "chat_share" IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
CREATE FUNCTION "sync_touch"(
	p_user_id uuid,
	p_entity text,
	p_entity_id uuid,
	p_content boolean,
	p_deleted boolean
) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
	v_version bigint;
BEGIN
	-- A cascade from deleting the account: its feed goes with it.
	IF NOT EXISTS (SELECT 1 FROM "user" WHERE "id" = p_user_id) THEN
		RETURN;
	END IF;
	INSERT INTO "sync_cursor" ("user_id", "version")
	VALUES (p_user_id, 1)
	ON CONFLICT ("user_id") DO UPDATE SET "version" = "sync_cursor"."version" + 1
	RETURNING "version" INTO v_version;
	INSERT INTO "sync_state" (
		"user_id", "entity", "entity_id", "version", "content_version", "deleted", "updated_at"
	)
	VALUES (p_user_id, p_entity, p_entity_id, v_version, v_version, p_deleted, now())
	ON CONFLICT ("user_id", "entity", "entity_id") DO UPDATE SET
		"version" = v_version,
		"content_version" = CASE WHEN p_content THEN v_version ELSE "sync_state"."content_version" END,
		"deleted" = p_deleted,
		"updated_at" = now();
	-- Only the user id: listeners pull to learn what changed.
	PERFORM pg_notify('user_sync', p_user_id::text);
END;
$$;
--> statement-breakpoint
-- `chat` itself. Its content (what the chat's page shows) changed only on
-- insert or when the selected branch or the active run moved; every other
-- column (title, pin, archive, read, model) is the list's.
CREATE FUNCTION "sync_chat_changed"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM "sync_touch"(NEW."user_id", 'chat', NEW."id", true, false);
	ELSIF TG_OP = 'UPDATE' THEN
		PERFORM "sync_touch"(
			NEW."user_id",
			'chat',
			NEW."id",
			NEW."selected_leaf_id" IS DISTINCT FROM OLD."selected_leaf_id"
				OR NEW."active_run_id" IS DISTINCT FROM OLD."active_run_id"
				OR NEW."active_message_id" IS DISTINCT FROM OLD."active_message_id",
			false
		);
	ELSE
		PERFORM "sync_touch"(OLD."user_id", 'chat', OLD."id", false, true);
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
-- A row that belongs to a chat (`message`, `message_feedback`,
-- `chat_share`): touch the chat, as content when TG_ARGV[0] is 'true'. A
-- chat gone by commit was deleted in the same transaction: its own
-- tombstone covers it.
CREATE FUNCTION "sync_chat_part_changed"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	v_chat_id uuid;
	v_user_id uuid;
BEGIN
	IF TG_OP = 'DELETE' THEN
		v_chat_id := OLD."chat_id";
	ELSE
		v_chat_id := NEW."chat_id";
	END IF;
	SELECT "user_id" INTO v_user_id FROM "chat" WHERE "id" = v_chat_id;
	IF v_user_id IS NOT NULL THEN
		PERFORM "sync_touch"(v_user_id, 'chat', v_chat_id, TG_ARGV[0]::boolean, false);
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "chat_sync_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "chat"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "sync_chat_changed"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "message_sync_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "message"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "sync_chat_part_changed"('true');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "message_feedback_sync_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "message_feedback"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "sync_chat_part_changed"('true');
--> statement-breakpoint
-- The list shows whether a chat is shared; the chat's content is the same.
CREATE CONSTRAINT TRIGGER "chat_share_sync_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "chat_share"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "sync_chat_part_changed"('false');
--> statement-breakpoint
-- Every existing chat gets its owner's versions 1..n in creation order.
INSERT INTO "sync_state" ("user_id", "entity", "entity_id", "version", "content_version", "deleted")
SELECT "user_id", 'chat', "id", "n", "n", false
FROM (
	SELECT
		"user_id",
		"id",
		row_number() OVER (PARTITION BY "user_id" ORDER BY "created_at", "id") AS "n"
	FROM "chat"
) AS "numbered";
--> statement-breakpoint
INSERT INTO "sync_cursor" ("user_id", "version")
SELECT "user_id", count(*) FROM "chat" GROUP BY "user_id";
