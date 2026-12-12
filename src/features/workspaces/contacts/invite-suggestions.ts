import { isValidInviteEmail } from "#/features/workspaces/invites/workspace-invite-rules";

export interface WorkspaceInviteSuggestion {
	email: string;
	/** Null unless this person accepted an invite between the two users. */
	name: string | null;
	image: string | null;
}

export const visibleInviteSuggestionLimit = 6;

function wordStartsWith(text: string, query: string) {
	return text
		.toLowerCase()
		.split(/[\s._+-]+/)
		.some((word) => word.startsWith(query));
}

/**
 * Suggestions matching what has been typed so far, in their original
 * (most-recent-first) order. A match is the email or the name starting with
 * the query, or any word of the name or of the email's local part (before
 * the @) starting with it, so "kim" finds "Alex Kim" and "alex.kim@school.edu".
 * Domains are not words on purpose: "gmail" would match nearly everyone.
 * Emails already added as chips are left out.
 */
export function filterInviteSuggestions(
	suggestions: readonly WorkspaceInviteSuggestion[],
	query: string,
	excludedEmails: readonly string[] = [],
	limit = visibleInviteSuggestionLimit,
) {
	const normalizedQuery = query.trim().toLowerCase();
	const excluded = new Set(excludedEmails.map((email) => email.toLowerCase()));
	const matches: WorkspaceInviteSuggestion[] = [];

	for (const suggestion of suggestions) {
		if (matches.length >= limit) {
			break;
		}

		if (excluded.has(suggestion.email.toLowerCase())) {
			continue;
		}

		if (
			!normalizedQuery ||
			suggestion.email.toLowerCase().startsWith(normalizedQuery) ||
			wordStartsWith(suggestion.email.split("@")[0] ?? "", normalizedQuery) ||
			(suggestion.name !== null &&
				(suggestion.name.toLowerCase().startsWith(normalizedQuery) ||
					wordStartsWith(suggestion.name, normalizedQuery)))
		) {
			matches.push(suggestion);
		}
	}

	return matches;
}

/**
 * Which suggestion starts highlighted after typing, so Enter picks it. Empty
 * input highlights nothing, so Enter keeps sending. A complete email address
 * highlights only an exact match: Enter must not swap the typed address for
 * a different contact that merely starts with it.
 */
export function getDefaultHighlightIndex(
	inputValue: string,
	visibleSuggestions: readonly WorkspaceInviteSuggestion[],
) {
	const typed = inputValue.trim().toLowerCase();

	if (!typed || visibleSuggestions.length === 0) {
		return -1;
	}

	if (isValidInviteEmail(typed)) {
		return visibleSuggestions.findIndex((suggestion) => suggestion.email.toLowerCase() === typed);
	}

	return 0;
}

export type InviteSuggestionKeyAction =
	/** An IME is composing: leave the key to it entirely. */
	| { type: "composing" }
	| { type: "move"; index: number }
	| { type: "pick"; index: number }
	| { type: "hide"; index: number }
	| { type: "dismiss" }
	/** Not a suggestion key: fall through to the field's own handling. */
	| { type: "default" };

/**
 * What a key in the email field does to the suggestion list. Arrows move the
 * highlight (wrapping), Enter adds the highlighted person, Shift+Delete stops
 * suggesting them (the browser autocomplete convention), and Escape closes
 * the list. Tab is never taken, so it always moves focus.
 */
export function getInviteSuggestionKeyAction(input: {
	key: string;
	shiftKey: boolean;
	isComposing: boolean;
	/** Safari reports the Enter that confirms IME text with isComposing false
	 * but keyCode 229, so both are checked. */
	keyCode: number;
	isOpen: boolean;
	activeIndex: number;
	count: number;
}): InviteSuggestionKeyAction {
	if (input.isComposing || input.keyCode === 229) {
		return { type: "composing" };
	}

	if ((input.key === "ArrowDown" || input.key === "ArrowUp") && input.count > 0) {
		const step = input.key === "ArrowDown" ? 1 : -1;
		const from = Math.min(input.activeIndex, input.count - 1);
		const index =
			from === -1 ? (step === 1 ? 0 : input.count - 1) : (from + step + input.count) % input.count;
		return { type: "move", index };
	}

	if (input.key === "Escape" && input.isOpen) {
		return { type: "dismiss" };
	}

	if (input.activeIndex >= 0 && input.key === "Enter") {
		return { type: "pick", index: input.activeIndex };
	}

	if (input.activeIndex >= 0 && input.key === "Delete" && input.shiftKey) {
		return { type: "hide", index: input.activeIndex };
	}

	return { type: "default" };
}
