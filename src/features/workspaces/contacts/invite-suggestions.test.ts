import { describe, expect, it } from "vitest";

import {
	filterInviteSuggestions,
	type WorkspaceInviteSuggestion,
} from "#/features/workspaces/contacts/invite-suggestions";

const alex: WorkspaceInviteSuggestion = {
	email: "alex.kim@school.edu",
	name: "Alex Kim",
	image: null,
};
const alicia: WorkspaceInviteSuggestion = {
	email: "alicia.r@gmail.com",
	name: null,
	image: null,
};
const sam: WorkspaceInviteSuggestion = {
	email: "sam@x.com",
	name: "Sam Lee",
	image: null,
};
const everyone = [alex, alicia, sam];

describe("filterInviteSuggestions", () => {
	it("returns everyone, in order, for an empty query", () => {
		expect(filterInviteSuggestions(everyone, "  ")).toEqual(everyone);
	});

	it("matches the start of the email or name, ignoring case", () => {
		expect(filterInviteSuggestions(everyone, "AL")).toEqual([alex, alicia]);
		expect(filterInviteSuggestions(everyone, "sam l")).toEqual([sam]);
	});

	it("matches the start of any word in the name or email", () => {
		expect(filterInviteSuggestions(everyone, "kim")).toEqual([alex]);
		expect(filterInviteSuggestions(everyone, "lee")).toEqual([sam]);
		expect(filterInviteSuggestions(everyone, "r")).toEqual([alicia]);
	});

	it("does not match the middle of a word", () => {
		expect(filterInviteSuggestions(everyone, "lex")).toEqual([]);
	});

	it("leaves out emails already added", () => {
		expect(filterInviteSuggestions(everyone, "", ["ALEX.KIM@school.edu"])).toEqual([alicia, sam]);
	});

	it("stops at the limit", () => {
		expect(filterInviteSuggestions(everyone, "", [], 2)).toEqual([alex, alicia]);
	});
});
