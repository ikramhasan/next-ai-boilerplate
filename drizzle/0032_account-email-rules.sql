CREATE TABLE "email_domain_rule" (
	"domain" text PRIMARY KEY NOT NULL,
	"rule" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_domain_rule_rule_check" CHECK ("email_domain_rule"."rule" in ('allow', 'block')),
	CONSTRAINT "email_domain_rule_domain_check" CHECK ("email_domain_rule"."domain" = lower(btrim("email_domain_rule"."domain")) and length("email_domain_rule"."domain") between 3 and 253)
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "mailbox" text;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_mailbox_key" UNIQUE("mailbox");--> statement-breakpoint
-- One account per mailbox (src/lib/auth/mailbox.ts, `mailboxOf`): the same
-- rule in SQL, so every writer of "user" obeys it, the previous release
-- during a deploy included. integration/account-rules.test.ts compares them.
CREATE FUNCTION "mailbox_of"(p_email text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
	v_email text := lower(btrim(p_email));
	v_domain text := substring(v_email from '[^@]*$');
	v_local text;
BEGIN
	IF position('@' in v_email) = 0 THEN
		RETURN v_email;
	END IF;
	v_local := left(v_email, length(v_email) - length(v_domain) - 1);
	-- A leading + is the whole name, not a tag.
	IF position('+' in v_local) > 1 THEN
		v_local := split_part(v_local, '+', 1);
	END IF;
	IF v_domain IN ('gmail.com', 'googlemail.com') THEN
		v_local := replace(v_local, '.', '');
		v_domain := 'gmail.com';
	END IF;
	RETURN v_local || '@' || v_domain;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "user_set_mailbox"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' OR NEW."email" IS DISTINCT FROM OLD."email" THEN
		NEW."mailbox" := mailbox_of(NEW."email");
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "user_mailbox" BEFORE INSERT OR UPDATE OF "email" ON "user"
FOR EACH ROW EXECUTE FUNCTION "user_set_mailbox"();
--> statement-breakpoint
-- Accounts that already share a mailbox all keep working: the confirmed,
-- then oldest, one holds it, the others stay null.
UPDATE "user" SET "mailbox" = "held"."mailbox"
FROM (
	SELECT DISTINCT ON (mailbox_of("email")) "id", mailbox_of("email") AS "mailbox"
	FROM "user"
	ORDER BY mailbox_of("email"), "email_verified" DESC, "created_at", "id"
) AS "held"
WHERE "user"."id" = "held"."id";
