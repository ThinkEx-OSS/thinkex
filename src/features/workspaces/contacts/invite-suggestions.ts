export interface WorkspaceInviteSuggestion {
	email: string;
	/** Null when the person was invited but has no account yet. */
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
 * the query, or any word in either starting with it, so "kim" finds
 * "Alex Kim" and "alex.kim@school.edu". Emails already added as chips are
 * left out.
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
			wordStartsWith(suggestion.email, normalizedQuery) ||
			(suggestion.name !== null &&
				(suggestion.name.toLowerCase().startsWith(normalizedQuery) ||
					wordStartsWith(suggestion.name, normalizedQuery)))
		) {
			matches.push(suggestion);
		}
	}

	return matches;
}
