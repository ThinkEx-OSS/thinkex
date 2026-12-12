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
	const joiner = { id: "joiner", email: "joiner@x.com", isAnonymous: false };

	it("links the invited address to the joiner and suggests the inviter back", () => {
		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner, invitedEmail: " Joiner@X.com" }),
		).toEqual([
			{
				ownerUserId: "inviter",
				ownerEmail: "inviter@x.com",
				email: " Joiner@X.com",
				contactUserId: "joiner",
			},
			{
				ownerUserId: "joiner",
				ownerEmail: "joiner@x.com",
				email: "inviter@x.com",
				contactUserId: "inviter",
			},
		]);
	});

	it("records nothing when a different account accepts a forwarded invite", () => {
		const forwardee = { id: "forwardee", email: "someone.else@x.com", isAnonymous: false };

		expect(
			buildInviteAcceptedContactWrites({
				inviter,
				joiner: forwardee,
				invitedEmail: "joiner@x.com",
			}),
		).toEqual([]);
	});

	it("records nothing for anonymous accounts, self-invites, or missing accounts", () => {
		const anonymous = { ...joiner, isAnonymous: true };

		expect(
			buildInviteAcceptedContactWrites({
				inviter,
				joiner: anonymous,
				invitedEmail: "joiner@x.com",
			}),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({
				inviter: { ...inviter, isAnonymous: true },
				joiner,
				invitedEmail: "joiner@x.com",
			}),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({ inviter, joiner: inviter, invitedEmail: "inviter@x.com" }),
		).toEqual([]);
		expect(
			buildInviteAcceptedContactWrites({
				inviter,
				joiner: undefined,
				invitedEmail: "joiner@x.com",
			}),
		).toEqual([]);
	});
});
