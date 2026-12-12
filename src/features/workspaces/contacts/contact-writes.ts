import { normalizeInviteEmail } from "#/features/workspaces/invites/workspace-invite-rules";

export interface UserContactWrite {
	ownerUserId: string;
	/** The owner's own address, so they are never suggested to themselves. */
	ownerEmail: string;
	email: string;
	/** Set only when an accepted invite proves which account this is. */
	contactUserId?: string | null;
}

export interface UserContactRow {
	id: string;
	ownerUserId: string;
	email: string;
	contactUserId: string | null;
	lastInteractedAt: Date;
}

/**
 * Rows for one upsert: emails normalized, the owner's own address and blanks
 * dropped, and one row per (owner, email), since Postgres rejects an upsert
 * that touches the same key twice. A known account link wins over none.
 */
export function buildUserContactRows(
	writes: readonly UserContactWrite[],
	now: Date,
	createId: () => string = () => crypto.randomUUID(),
): UserContactRow[] {
	const rowsByKey = new Map<string, UserContactRow>();

	for (const write of writes) {
		const email = normalizeInviteEmail(write.email);

		if (!email || email === normalizeInviteEmail(write.ownerEmail)) {
			continue;
		}

		const key = `${write.ownerUserId}\u0000${email}`;
		const existing = rowsByKey.get(key);

		if (existing) {
			existing.contactUserId ??= write.contactUserId ?? null;
			continue;
		}

		rowsByKey.set(key, {
			id: createId(),
			ownerUserId: write.ownerUserId,
			email,
			contactUserId: write.contactUserId ?? null,
			lastInteractedAt: now,
		});
	}

	return [...rowsByKey.values()];
}

interface InvitePerson {
	id: string;
	email: string;
	isAnonymous: boolean | null;
}

/**
 * After an email invite is accepted: the inviter's suggestion for the address
 * they typed gets linked to the account that accepted it, and the joiner gets
 * the inviter as a suggestion. The joiner's own address is not added for the
 * inviter, because it may differ from the one they invited. Nothing is
 * recorded for anonymous accounts or self-invites.
 */
export function buildInviteAcceptedContactWrites(input: {
	inviter: InvitePerson | undefined;
	joiner: InvitePerson | undefined;
	invitedEmail: string;
}): UserContactWrite[] {
	const { inviter, joiner } = input;

	if (
		!inviter ||
		!joiner ||
		inviter.id === joiner.id ||
		inviter.isAnonymous ||
		joiner.isAnonymous
	) {
		return [];
	}

	return [
		{
			ownerUserId: inviter.id,
			ownerEmail: inviter.email,
			email: input.invitedEmail,
			contactUserId: joiner.id,
		},
		{
			ownerUserId: joiner.id,
			ownerEmail: joiner.email,
			email: inviter.email,
			contactUserId: inviter.id,
		},
	];
}
