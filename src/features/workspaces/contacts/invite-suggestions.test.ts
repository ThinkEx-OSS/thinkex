import { describe, expect, it } from "vitest";

import {
	filterInviteSuggestions,
	getDefaultHighlightIndex,
	getInviteSuggestionKeyAction,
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

	it("does not treat the email domain as words", () => {
		expect(filterInviteSuggestions(everyone, "school")).toEqual([]);
		expect(filterInviteSuggestions(everyone, "gmail")).toEqual([]);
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

describe("getDefaultHighlightIndex", () => {
	it("highlights nothing for an empty field, so Enter still sends", () => {
		expect(getDefaultHighlightIndex(" ", everyone)).toBe(-1);
	});

	it("highlights the first match for partial text", () => {
		expect(getDefaultHighlightIndex("al", [alex, alicia])).toBe(0);
	});

	it("does not swap a complete email for a different contact", () => {
		const longer = { email: "sam@x.com.au", name: null, image: null };
		expect(getDefaultHighlightIndex("sam@x.com", [longer])).toBe(-1);
		expect(getDefaultHighlightIndex("SAM@x.com", [longer, sam])).toBe(1);
	});

	it("highlights nothing when nothing is visible", () => {
		expect(getDefaultHighlightIndex("zz", [])).toBe(-1);
	});
});

describe("getInviteSuggestionKeyAction", () => {
	const open = {
		shiftKey: false,
		isComposing: false,
		keyCode: 0,
		isOpen: true,
		activeIndex: 0,
		count: 3,
	};

	it("leaves every key to an IME that is composing", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Enter", isComposing: true })).toEqual({
			type: "composing",
		});
	});

	it("treats keyCode 229 as composing, for Safari's IME confirm", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Enter", keyCode: 229 })).toEqual({
			type: "composing",
		});
	});

	it("moves the highlight with the arrows, wrapping at both ends", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "ArrowDown" })).toEqual({
			type: "move",
			index: 1,
		});
		expect(getInviteSuggestionKeyAction({ ...open, key: "ArrowUp" })).toEqual({
			type: "move",
			index: 2,
		});
		expect(
			getInviteSuggestionKeyAction({ ...open, key: "ArrowDown", activeIndex: -1, isOpen: false }),
		).toEqual({ type: "move", index: 0 });
		expect(getInviteSuggestionKeyAction({ ...open, key: "ArrowUp", activeIndex: -1 })).toEqual({
			type: "move",
			index: 2,
		});
	});

	it("ignores the arrows when there is nothing to suggest", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "ArrowDown", count: 0 })).toEqual({
			type: "default",
		});
	});

	it("adds the highlighted person on Enter", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Enter", activeIndex: 1 })).toEqual({
			type: "pick",
			index: 1,
		});
	});

	it("leaves Enter to the field when nothing is highlighted", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Enter", activeIndex: -1 })).toEqual({
			type: "default",
		});
	});

	it("never takes Tab, so focus can move on", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Tab" })).toEqual({ type: "default" });
	});

	it("hides the highlighted person on Shift+Delete only", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Delete", shiftKey: true })).toEqual({
			type: "hide",
			index: 0,
		});
		expect(getInviteSuggestionKeyAction({ ...open, key: "Delete" })).toEqual({ type: "default" });
	});

	it("closes an open list on Escape and otherwise leaves Escape to the dialog", () => {
		expect(getInviteSuggestionKeyAction({ ...open, key: "Escape" })).toEqual({ type: "dismiss" });
		expect(getInviteSuggestionKeyAction({ ...open, key: "Escape", isOpen: false })).toEqual({
			type: "default",
		});
	});
});
