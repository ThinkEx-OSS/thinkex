import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { user, userContacts, workspaceInvites, workspaceMembers } from "#/db/schema";
import type { createDbContext } from "#/db/server";
import type { WorkspaceInviteSuggestion } from "#/features/workspaces/contacts/invite-suggestions";
import {
	getGrantableInviteRoles,
	normalizeInviteEmail,
} from "#/features/workspaces/invites/workspace-invite-rules";
import {
	getWorkspaceMemberRole,
	WorkspaceForbiddenError,
} from "#/features/workspaces/server/permissions";

type Db = Awaited<ReturnType<typeof createDbContext>>["db"];

// The share dialog filters this list on the client as you type, so it is
// fetched once per dialog open. Large enough for nearly everyone's whole
// history; past it, the least recent people drop off.
export const inviteSuggestionLimit = 200;

/**
 * Remember that `ownerUserId` shared a workspace with each of `emails`, so
 * they are suggested next time. Re-sharing bumps recency and count, and brings
 * back a suggestion the owner had hidden.
 */
export async function recordUserContacts(
	db: Pick<Db, "insert">,
	input: { ownerUserId: string; ownerEmail: string; emails: string[] },
) {
	const ownerEmail = normalizeInviteEmail(input.ownerEmail);
	const emails = [...new Set(input.emails.map(normalizeInviteEmail))].filter(
		(email) => email && email !== ownerEmail,
	);

	if (emails.length === 0) {
		return;
	}

	const now = new Date();

	await db
		.insert(userContacts)
		.values(
			emails.map((email) => ({
				id: crypto.randomUUID(),
				ownerUserId: input.ownerUserId,
				email,
				lastInteractedAt: now,
			})),
		)
		.onConflictDoUpdate({
			target: [userContacts.ownerUserId, userContacts.email],
			set: {
				interactionCount: sql`${userContacts.interactionCount} + 1`,
				lastInteractedAt: now,
				hiddenAt: null,
			},
		});
}

/**
 * Record both directions after someone joins through an invite: the person
 * who sent it now suggests the joiner, and the joiner suggests them. Anonymous
 * accounts are left out on both sides.
 */
export async function recordInviteAcceptedContacts(
	db: Pick<Db, "insert" | "select">,
	input: { inviterUserId: string; joinerUserId: string },
) {
	if (input.inviterUserId === input.joinerUserId) {
		return;
	}

	const people = await db
		.select({ id: user.id, email: user.email, isAnonymous: user.isAnonymous })
		.from(user)
		.where(inArray(user.id, [input.inviterUserId, input.joinerUserId]));

	const inviter = people.find((person) => person.id === input.inviterUserId);
	const joiner = people.find((person) => person.id === input.joinerUserId);

	if (!inviter || !joiner || inviter.isAnonymous || joiner.isAnonymous) {
		return;
	}

	await recordUserContacts(db, {
		ownerUserId: inviter.id,
		ownerEmail: inviter.email,
		emails: [joiner.email],
	});
	await recordUserContacts(db, {
		ownerUserId: joiner.id,
		ownerEmail: joiner.email,
		emails: [inviter.email],
	});
}

/**
 * The current user's past collaborators to suggest when inviting people to
 * this workspace, most recent first. Leaves out anyone already a member or
 * with a pending invite here, and anyone the user hid.
 */
export async function listWorkspaceInviteSuggestions(
	db: Db,
	input: { workspaceId: string; userId: string },
): Promise<WorkspaceInviteSuggestion[]> {
	const role = await getWorkspaceMemberRole(db, input);

	if (!role || getGrantableInviteRoles(role).length === 0) {
		throw new WorkspaceForbiddenError();
	}

	const memberEmails = db
		.select({ email: sql`lower(${user.email})` })
		.from(workspaceMembers)
		.innerJoin(user, eq(workspaceMembers.userId, user.id))
		.where(eq(workspaceMembers.workspaceId, input.workspaceId));

	const pendingInviteEmails = db
		.select({ email: sql`lower(${workspaceInvites.email})` })
		.from(workspaceInvites)
		.where(
			and(
				eq(workspaceInvites.workspaceId, input.workspaceId),
				eq(workspaceInvites.type, "email"),
				eq(workspaceInvites.status, "pending"),
				// A null here would make `not in` reject every row.
				isNotNull(workspaceInvites.email),
			),
		);

	const rows = await db
		.select({
			email: userContacts.email,
			name: user.name,
			image: user.image,
			isAnonymous: user.isAnonymous,
		})
		.from(userContacts)
		.leftJoin(user, eq(user.email, userContacts.email))
		.where(
			and(
				eq(userContacts.ownerUserId, input.userId),
				isNull(userContacts.hiddenAt),
				sql`${userContacts.email} not in (${memberEmails})`,
				sql`${userContacts.email} not in (${pendingInviteEmails})`,
			),
		)
		.orderBy(desc(userContacts.lastInteractedAt), desc(userContacts.interactionCount))
		.limit(inviteSuggestionLimit);

	return rows
		.filter((row) => !row.isAnonymous)
		.map((row) => ({ email: row.email, name: row.name, image: row.image }));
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
