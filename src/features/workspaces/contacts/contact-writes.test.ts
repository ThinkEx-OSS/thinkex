import { describe, expect, it } from "vitest";

import {
	buildInviteAcceptedContactWrites,
	buildUserContactRows,
} from "#/features/workspaces/contacts/contact-writes";

const now = new Date("2026-12-11T00:00:00.000Z");
let nextId = 0;
const createId = () => `id-${++nextId}`;

describe("buildUserContactRows", () => {
	it("normalizes emails and drops blanks and the owner's own address", () => {
		const rows = buildUserContactRows(
			[
				{ ownerUserId: "o", ownerEmail: "Me@x.com", email: " Sam@X.com " },
				{ ownerUserId: "o", ownerEmail: "Me@x.com", email: "me@x.com" },
				{ ownerUserId: "o", ownerEmail: "Me@x.com", email: "  " },
			],
			now,
			createId,
		);

		expect(rows.map((row) => row.email)).toEqual(["sam@x.com"]);
		expect(rows[0]).toMatchObject({ ownerUserId: "o", contactUserId: null, lastInteractedAt: now });
	});

	it("keeps one row per owner and email, preferring a known account", () => {
		const rows = buildUserContactRows(
			[
				{ ownerUserId: "o", ownerEmail: "me@x.com", email: "sam@x.com" },
				{ ownerUserId: "o", ownerEmail: "me@x.com", email: "SAM@x.com", contactUserId: "sam" },
				{ ownerUserId: "p", ownerEmail: "p@x.com", email: "sam@x.com" },
			],
			now,
			createId,
		);

		expect(rows.map((row) => [row.ownerUserId, row.email, row.contactUserId])).toEqual([
			["o", "sam@x.com", "sam"],
			["p", "sam@x.com", null],
		]);
	});
});

describe("buildInviteAcceptedContactWrites", () => {
	const inviter = { id: "inviter", email: "inviter@x.com", isAnonymous: false };
	const joiner = { id: "joiner", email: "joiner.work@x.com", isAnonymous: false };

	it("links the invited address to the joiner and suggests the inviter back", () => {
		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner, invitedEmail: "joiner@x.com" }),
		).toEqual([
			{
				ownerUserId: "inviter",
				ownerEmail: "inviter@x.com",
				email: "joiner@x.com",
				contactUserId: "joiner",
			},
			{
				ownerUserId: "joiner",
				ownerEmail: "joiner.work@x.com",
				email: "inviter@x.com",
				contactUserId: "inviter",
			},
		]);
	});

	it("does not reveal the joiner's own address when it differs from the invited one", () => {
		const writes = buildInviteAcceptedContactWrites({
			inviter,
			joiner,
			invitedEmail: "joiner@x.com",
		});

		expect(writes.some((write) => write.email === joiner.email)).toBe(false);
	});

	it("records nothing for anonymous accounts, self-invites, or missing accounts", () => {
		const anonymous = { ...joiner, isAnonymous: true };

		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner: anonymous, invitedEmail: "a@x.com" }),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({ inviter: anonymous, joiner, invitedEmail: "a@x.com" }),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner: inviter, invitedEmail: "a@x.com" }),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner: undefined, invitedEmail: "a@x.com" }),
		).toEqual([]);
	});
});
