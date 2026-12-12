import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { user, userContacts, workspaceInvites, workspaceMembers } from "#/db/schema";
import type { createDbContext } from "#/db/server";
import {
	buildInviteAcceptedContactWrites,
	buildUserContactRows,
	type UserContactWrite,
} from "#/features/workspaces/contacts/contact-writes";
import type { WorkspaceInviteSuggestion } from "#/features/workspaces/contacts/invite-suggestions";
import {
	getGrantableInviteRoles,
	normalizeInviteEmail,
} from "#/features/workspaces/invites/workspace-invite-rules";
import {
	getWorkspaceMemberRole,
	WorkspaceForbiddenError,
} from "#/features/workspaces/server/permissions";
import { recordOperationalFailure } from "#/integrations/observability/operational-events";

type Db = Awaited<ReturnType<typeof createDbContext>>["db"];

// The share dialog filters this list on the client as you type, so it is
// fetched once per dialog open. Large enough for nearly everyone's whole
// history; past it, the least recent people drop off.
export const inviteSuggestionLimit = 200;

/**
 * Upsert every contact in one statement, so a pair recorded together lands
 * together. Sharing again bumps recency and count, brings back a hidden
 * suggestion, and keeps an account link once one is known.
 */
async function upsertUserContacts(db: Pick<Db, "insert">, writes: UserContactWrite[]) {
	const rows = buildUserContactRows(writes, new Date());

	if (rows.length === 0) {
		return;
	}

	await db
		.insert(userContacts)
		.values(rows)
		.onConflictDoUpdate({
			target: [userContacts.ownerUserId, userContacts.email],
			set: {
				contactUserId: sql`coalesce(excluded.contact_user_id, ${userContacts.contactUserId})`,
				interactionCount: sql`${userContacts.interactionCount} + 1`,
				lastInteractedAt: sql`excluded.last_interacted_at`,
				hiddenAt: null,
			},
		});
}

function getPostgresErrorCode(error: unknown): string | undefined {
	for (let current = error, depth = 0; current && depth < 3; depth++) {
		if (typeof current !== "object") {
			return undefined;
		}
		const code = (current as { code?: unknown }).code;
		if (typeof code === "string") {
			return code;
		}
		current = (current as { cause?: unknown }).cause;
	}
	return undefined;
}

/**
 * Suggestions are a convenience: a failure here must never fail the invite
 * or join that triggered it. The report carries only the operation and the
 * Postgres error code. Query errors embed the SQL parameters, which are
 * email addresses, so the original error is never logged.
 */
async function runContactWrite(
	write: () => Promise<void>,
	report: { event: string; distinctId: string },
) {
	try {
		await write();
	} catch (error) {
		const safeError = new Error("Recording user contacts failed.");
		safeError.name = "UserContactsWriteError";
		recordOperationalFailure({
			distinctId: report.distinctId,
			error: safeError,
			event: report.event,
			fields: { db_error_code: getPostgresErrorCode(error) ?? null },
		});
	}
}

/**
 * Once email invites are saved, each invited address becomes a suggestion.
 * Runs before the emails go out on purpose: an invite whose email fails to
 * send still exists and can be resent, so the person was still invited.
 */
export async function recordInvitedContacts(
	db: Pick<Db, "insert">,
	input: { inviterUserId: string; inviterEmail: string; emails: string[] },
) {
	await runContactWrite(
		() =>
			upsertUserContacts(
				db,
				input.emails.map((email) => ({
					ownerUserId: input.inviterUserId,
					ownerEmail: input.inviterEmail,
					email,
				})),
			),
		{ event: "user_contacts_record_invited", distinctId: input.inviterUserId },
	);
}

/** After an email invite is accepted; see `buildInviteAcceptedContactWrites`. */
export async function recordInviteAcceptedContacts(
	db: Pick<Db, "insert" | "select">,
	input: { inviterUserId: string; joinerUserId: string; invitedEmail: string },
) {
	await runContactWrite(
		async () => {
			const people = await db
				.select({ id: user.id, email: user.email, isAnonymous: user.isAnonymous })
				.from(user)
				.where(inArray(user.id, [input.inviterUserId, input.joinerUserId]));

			await upsertUserContacts(
				db,
				buildInviteAcceptedContactWrites({
					inviter: people.find((person) => person.id === input.inviterUserId),
					joiner: people.find((person) => person.id === input.joinerUserId),
					invitedEmail: input.invitedEmail,
				}),
			);
		},
		{ event: "user_contacts_record_invite_accepted", distinctId: input.joinerUserId },
	);
}

/**
 * The current user's past collaborators to suggest when inviting people to
 * this workspace, most recent first. Leaves out anyone already a member or
 * with a live invite here, anyone the user hid, and anonymous accounts.
 * Names and avatars appear only for people linked by an accepted invite.
 */
export async function listWorkspaceInviteSuggestions(
	db: Db,
	input: { workspaceId: string; userId: string },
): Promise<WorkspaceInviteSuggestion[]> {
	const role = await getWorkspaceMemberRole(db, input);

	if (!role || getGrantableInviteRoles(role).length === 0) {
		throw new WorkspaceForbiddenError();
	}

	const memberUserIds = db
		.select({ userId: workspaceMembers.userId })
		.from(workspaceMembers)
		.where(eq(workspaceMembers.workspaceId, input.workspaceId));

	const memberEmails = db
		.select({ email: sql`lower(${user.email})` })
		.from(workspaceMembers)
		.innerJoin(user, eq(workspaceMembers.userId, user.id))
		.where(eq(workspaceMembers.workspaceId, input.workspaceId));

	// Same rule as the dialog's pending-invite list: an expired invite no
	// longer counts, so its invitee is suggested again.
	const liveInviteEmails = db
		.select({ email: sql`lower(${workspaceInvites.email})` })
		.from(workspaceInvites)
		.where(
			and(
				eq(workspaceInvites.workspaceId, input.workspaceId),
				eq(workspaceInvites.type, "email"),
				eq(workspaceInvites.status, "pending"),
				// A null here would make `not in` reject every row.
				isNotNull(workspaceInvites.email),
				or(isNull(workspaceInvites.expiresAt), gt(workspaceInvites.expiresAt, new Date())),
			),
		);

	const rows = await db
		.select({
			email: userContacts.email,
			name: user.name,
			image: user.image,
		})
		.from(userContacts)
		.leftJoin(user, eq(user.id, userContacts.contactUserId))
		.where(
			and(
				eq(userContacts.ownerUserId, input.userId),
				isNull(userContacts.hiddenAt),
				// Before the limit, so anonymous rows never take a slot. No linked
				// account (null) still qualifies.
				sql`${user.isAnonymous} is not true`,
				sql`${userContacts.email} not in (${memberEmails})`,
				or(
					isNull(userContacts.contactUserId),
					sql`${userContacts.contactUserId} not in (${memberUserIds})`,
				),
				sql`${userContacts.email} not in (${liveInviteEmails})`,
			),
		)
		.orderBy(desc(userContacts.lastInteractedAt), desc(userContacts.interactionCount))
		.limit(inviteSuggestionLimit);

	return rows;
}

export async function hideInviteSuggestion(
	db: Pick<Db, "update">,
	input: { userId: string; email: string },
) {
	await db
		.update(userContacts)
		.set({ hiddenAt: new Date() })
		.where(
			and(
				eq(userContacts.ownerUserId, input.userId),
				eq(userContacts.email, normalizeInviteEmail(input.email)),
			),
		);
}
