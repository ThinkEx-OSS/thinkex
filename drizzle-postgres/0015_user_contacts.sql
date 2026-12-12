CREATE TABLE "user_contacts" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"email" text NOT NULL,
	"interaction_count" integer DEFAULT 1 NOT NULL,
	"last_interacted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_contacts" ADD CONSTRAINT "user_contacts_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_contacts_owner_email_unique" ON "user_contacts" USING btree ("owner_user_id","email");--> statement-breakpoint
CREATE INDEX "user_contacts_owner_recent_idx" ON "user_contacts" USING btree ("owner_user_id","last_interacted_at");--> statement-breakpoint
-- Backfill suggestions from sharing that happened before this table existed:
-- 1. every email someone invited (any invite status), for the inviter;
-- 2. the inviter, for whoever's account matches an accepted email invite;
-- 3. the workspace owner and each other member, both ways. Share-link joins
--    never recorded who shared the link, so the owner stands in for them.
-- Anonymous users get no suggestions and are never suggested.
INSERT INTO "user_contacts" ("id", "owner_user_id", "email", "interaction_count", "last_interacted_at", "created_at")
SELECT
	gen_random_uuid()::text,
	pairs.owner_user_id,
	pairs.email,
	count(*)::integer,
	max(pairs.interacted_at),
	min(pairs.interacted_at)
FROM (
	SELECT i."created_by_user_id" AS owner_user_id, lower(trim(i."email")) AS email, i."updated_at" AS interacted_at
	FROM "workspace_invites" i
	WHERE i."type" = 'email' AND i."email" IS NOT NULL

	UNION ALL

	SELECT invitee."id", lower(trim(inviter."email")), i."updated_at"
	FROM "workspace_invites" i
	JOIN "user" invitee ON lower(invitee."email") = lower(trim(i."email"))
	JOIN "user" inviter ON inviter."id" = i."created_by_user_id"
	WHERE i."type" = 'email' AND i."status" = 'accepted'

	UNION ALL

	SELECT w."owner_id", lower(member_user."email"), m."created_at"
	FROM "workspace_members" m
	JOIN "workspaces" w ON w."id" = m."workspace_id"
	JOIN "user" member_user ON member_user."id" = m."user_id"
	WHERE m."user_id" <> w."owner_id"

	UNION ALL

	SELECT m."user_id", lower(owner_user."email"), m."created_at"
	FROM "workspace_members" m
	JOIN "workspaces" w ON w."id" = m."workspace_id"
	JOIN "user" owner_user ON owner_user."id" = w."owner_id"
	WHERE m."user_id" <> w."owner_id"
) pairs
JOIN "user" owner_account ON owner_account."id" = pairs.owner_user_id
LEFT JOIN "user" contact_account ON lower(contact_account."email") = pairs.email
WHERE coalesce(owner_account."is_anonymous", false) = false
	AND coalesce(contact_account."is_anonymous", false) = false
	AND pairs.email <> lower(owner_account."email")
	AND pairs.email <> ''
GROUP BY pairs.owner_user_id, pairs.email
ON CONFLICT ("owner_user_id", "email") DO NOTHING;
