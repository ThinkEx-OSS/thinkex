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
