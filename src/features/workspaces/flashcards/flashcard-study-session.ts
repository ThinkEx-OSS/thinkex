import type { Flashcard } from "#/features/workspaces/flashcards/flashcard-content";
import type {
	FlashcardStudyProgress,
	FlashcardStudyRating,
	FlashcardStudyState,
} from "#/features/workspaces/flashcards/flashcard-study-state";
import { shuffleInPlace } from "#/lib/shuffle";

export type FlashcardStudyMode = "all" | "missed";

export function getFlashcardStudyViewState(input: {
	currentRating?: FlashcardStudyRating;
	flipped: boolean;
	mode: FlashcardStudyMode;
	progress: FlashcardStudyProgress;
	sessionPosition: number;
	sessionTotal: number;
	shuffled: boolean;
	sourceCardNumber: number;
}) {
	const side = input.flipped ? "back shown" : "front shown";
	const order = input.shuffled ? "shuffled" : "original order";
	const mode = input.mode === "missed" ? "missed cards" : "all cards";
	const rating = input.currentRating
		? `, marked ${input.currentRating === "again" ? "no" : input.currentRating === "good" ? "yes" : input.currentRating}`
		: "";
	return {
		label: `card ${input.sourceCardNumber}`,
		detail: `card ${input.sourceCardNumber} of ${input.progress.totalCards}, ${side}, set progress: ${input.progress.reviewedCount} of ${input.progress.totalCards} reviewed (${input.progress.gotItCount} got it, ${input.progress.missedCount} missed), session: ${mode}, position ${input.sessionPosition} of ${input.sessionTotal}, ${order}${rating}`,
	};
}

/** Builds one stable study queue without changing the set's authored order. */
export function createFlashcardStudyQueue(
	input: {
		cards: Flashcard[];
		mode: FlashcardStudyMode;
		shuffled: boolean;
		studyState: FlashcardStudyState;
	},
	random: () => number = Math.random,
) {
	const cardIds: string[] = [];
	for (const card of input.cards) {
		if (input.mode === "all" || input.studyState.cards[card.id]?.lastRating === "again") {
			cardIds.push(card.id);
		}
	}

	return input.shuffled ? shuffleInPlace(cardIds, random) : cardIds;
}

/**
 * Where a study session picks up after this view changed the set itself. A
 * changed set remounts the session, which would otherwise start over at the
 * first card with a freshly shuffled queue.
 */
export interface FlashcardSessionResume {
	/** The card to open. */
	cardId: string;
	/** The queue being studied, kept so a change neither reorders nor reshuffles it. */
	cardIds: string[];
	flipped?: boolean;
	mode: FlashcardStudyMode;
	shuffled: boolean;
}

/**
 * Rebuilds a session's queue and position from a resume. Cards that left the
 * set drop out of the queue; in "all" mode, cards that joined it are appended.
 * If nothing in the queue remains (say, the last missed card was deleted), it
 * falls back to the whole set so the session keeps going.
 */
export function resumeFlashcardStudyQueue(
	input: { cards: Flashcard[]; resume: FlashcardSessionResume; studyState: FlashcardStudyState },
	random: () => number = Math.random,
) {
	const { cards, resume, studyState } = input;
	const present = new Set(cards.map((card) => card.id));
	let mode = resume.mode;
	let cardIds = resume.cardIds.filter((cardId) => present.has(cardId));
	if (mode === "all") {
		const queued = new Set(cardIds);
		for (const card of cards) if (!queued.has(card.id)) cardIds.push(card.id);
	}
	if (cardIds.length === 0) {
		mode = "all";
		cardIds = createFlashcardStudyQueue(
			{ cards, mode, shuffled: resume.shuffled, studyState },
			random,
		);
	}
	return {
		cardIds,
		currentIndex: Math.max(0, cardIds.indexOf(resume.cardId)),
		flipped: resume.flipped ?? false,
		mode,
		shuffled: resume.shuffled,
	};
}

/**
 * Tracks which resume a viewer's session should open on. A local change's
 * resume waits as `pending` until its version lands, then becomes `bound` to
 * that version. Keeping the two apart means starting another change never
 * disturbs the session currently showing.
 */
export interface FlashcardResumeState {
	/** The resume the session for `version` opens on. */
	bound: { operation: number; resume: FlashcardSessionResume; version: string } | null;
	/** The local change in flight. `pinnedVersion` is the version it was last bound to early. */
	pending: {
		operation: number;
		pinnedVersion?: string;
		/** A deletion's card: a version still holding it is not the deletion's. */
		removedCardId?: string;
		resume: FlashcardSessionResume;
		/**
		 * Set when the change succeeded without a version of its own (a retried
		 * add): the first version that holds its card, even the current one,
		 * finishes it.
		 */
		repeated?: boolean;
		sinceVersion: string;
	} | null;
}

/**
 * Binds the pending resume to each newer version that has the change's
 * effect, so it applies even when that version's broadcast beats the change's
 * response, and follows on to the change's own version if a collaborator's
 * landed first.
 */
export function pinPendingResume(
	state: FlashcardResumeState,
	current: {
		cards: Flashcard[];
		/** The item version the cards were read at; cards are read live, so it can be newer. */
		readVersion: string;
		version: string;
	},
): FlashcardResumeState {
	const { pending } = state;
	if (
		!pending ||
		current.readVersion !== current.version ||
		(!pending.repeated && current.version === pending.sinceVersion) ||
		current.version === pending.pinnedVersion ||
		!current.cards.some((card) => card.id === pending.resume.cardId) ||
		current.cards.some((card) => card.id === pending.removedCardId)
	) {
		return state;
	}
	return {
		bound: { operation: pending.operation, resume: pending.resume, version: current.version },
		pending: pending.repeated ? null : { ...pending, pinnedVersion: current.version },
	};
}

/**
 * Settles a change the server found already made: a retry whose first try
 * landed but whose response was lost. Its card may not have reached this view
 * yet, so the resume waits for the first version that holds it.
 */
export function settleRepeatedChange(
	state: FlashcardResumeState,
	operation: number,
): FlashcardResumeState {
	const { pending } = state;
	if (pending?.operation !== operation) return state;
	if (pending.pinnedVersion !== undefined) return { ...state, pending: null };
	return { ...state, pending: { ...pending, repeated: true } };
}

/**
 * Settles a change. Only the change that set the pending resume may settle
 * it. On success it binds to the version the change produced, unless an
 * early pin already holds a newer one (a collaborator's version that landed
 * after it). `resultVersion` is null when the change failed or changed nothing.
 */
export function settlePendingResume(
	state: FlashcardResumeState,
	operation: number,
	resultVersion: string | null,
): FlashcardResumeState {
	const { pending } = state;
	if (pending?.operation !== operation) return state;
	if (resultVersion === null) return { ...state, pending: null };
	const pinned = state.bound?.operation === operation ? state.bound.version : undefined;
	if (pinned !== undefined && Date.parse(pinned) >= Date.parse(resultVersion)) {
		return { ...state, pending: null };
	}
	return {
		bound: { operation, resume: pending.resume, version: resultVersion },
		pending: null,
	};
}
