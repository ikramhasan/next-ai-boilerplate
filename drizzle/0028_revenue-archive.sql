-- Deleting an account keeps what it contributed to the admin revenue
-- figures (src/db/schema/revenue-archive.ts, src/lib/admin/revenue.ts):
-- its paid months, its credit pack sales and refunds, and when it signed
-- up, under a new random id with nothing that identifies the user.
-- Without it, a subscriber who leaves and deletes the account would vanish
-- from every past period, and their churn would never be counted.
--
-- A BEFORE DELETE row trigger on "user", so whatever deletes an account
-- (Better Auth, a script) archives it, in the same transaction: the copy
-- commits or rolls back with the deletion. The billing rows are still
-- there when it runs (foreign key cascades happen after the row is gone).
--
-- A month still open is closed at the deletion (its subscription was ended
-- at the provider first, `beforeDelete` in auth.ts). Prices are copied as
-- stored; the figures apply the same list-price fallback to a month
-- without one. A pack's cents are worked out as `packSales` in revenue.ts
-- does: the list price, and for a refund its share of it.
--
-- An admin's account is not a sign-up: kept only for any revenue it had.

CREATE FUNCTION "revenue_archive_account"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	v_account uuid := gen_random_uuid();
	v_admin boolean;
BEGIN
	v_admin := EXISTS (SELECT 1 FROM "admin" WHERE "user_id" = OLD."id");
	IF v_admin
		AND NOT EXISTS (SELECT 1 FROM "billing_allowance" WHERE "user_id" = OLD."id")
		AND NOT EXISTS (SELECT 1 FROM "credit_pack_order" WHERE "user_id" = OLD."id" AND "status" = 'paid')
	THEN
		RETURN OLD;
	END IF;

	INSERT INTO "revenue_archive_account" ("id", "signed_up_at", "deleted_at")
	VALUES (v_account, CASE WHEN v_admin THEN NULL ELSE OLD."created_at" END, now());

	INSERT INTO "revenue_archive_month" (
		"account_id", "source", "plan", "interval", "period_start", "period_end",
		"finish", "mrr_cents", "upgraded_at", "upgraded_from_plan",
		"upgraded_from_mrr_cents"
	)
	SELECT v_account, s."source", a."plan", coalesce(a."interval", s."interval"),
		a."period_start", a."period_end",
		least(a."period_end", coalesce(a."settled_at", now())),
		a."mrr_cents", a."upgraded_at", a."upgraded_from_plan",
		a."upgraded_from_mrr_cents"
	FROM "billing_allowance" a
	JOIN "billing_subscription" s ON s."id" = a."subscription_id"
	WHERE a."user_id" = OLD."id";

	INSERT INTO "revenue_archive_pack" ("account_id", "source", "at", "cents", "orders")
	SELECT v_account, o."source", o."paid_at",
		coalesce(o."price_cents", o."credit_micros" / 1000000), 1
	FROM "credit_pack_order" o
	WHERE o."user_id" = OLD."id" AND o."status" = 'paid'
	UNION ALL
	SELECT v_account, o."source", g."created_at",
		-round(-g."amount_micros"::numeric
			* coalesce(o."price_cents", o."credit_micros" / 1000000)
			/ o."credit_micros")::bigint,
		0
	FROM "credit_grant" g
	JOIN "credit_pack_order" o ON o."id" = g."pack_order_id"
	WHERE o."user_id" = OLD."id" AND g."kind" = 'credit_pack_refund';

	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "user_revenue_archive_trigger"
BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "revenue_archive_account"();
