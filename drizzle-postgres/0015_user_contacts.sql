CREATE TABLE "user_contacts" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"email" text NOT NULL,
	"contact_user_id" text,
	"interaction_count" integer DEFAULT 1 NOT NULL,
	"last_interacted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_contacts" ADD CONSTRAINT "user_contacts_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_contacts" ADD CONSTRAINT "user_contacts_contact_user_id_user_id_fk" FOREIGN KEY ("contact_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_contacts_owner_email_unique" ON "user_contacts" USING btree ("owner_user_id","email");--> statement-breakpoint
CREATE INDEX "user_contacts_owner_recent_idx" ON "user_contacts" USING btree ("owner_user_id","last_interacted_at");--> statement-breakpoint
CREATE INDEX "user_contacts_contact_user_id_idx" ON "user_contacts" USING btree ("contact_user_id");