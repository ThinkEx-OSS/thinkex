import { describe, expect, it } from "vitest";

import type { Flashcard } from "#/features/workspaces/flashcards/flashcard-content";
import {
	createFlashcardStudyQueue,
	getFlashcardStudyViewState,
	pinPendingResume,
	resumeFlashcardStudyQueue,
	settlePendingResume,
	settleRepeatedChange,
	type FlashcardResumeState,
} from "#/features/workspaces/flashcards/flashcard-study-session";
import type { FlashcardStudyState } from "#/features/workspaces/flashcards/flashcard-study-state";

const cards = [
	"11111111-1111-4111-8111-111111111111",
	"22222222-2222-4222-8222-222222222222",
	"33333333-3333-4333-8333-333333333333",
].map((id) => ({ id }) as Flashcard);

const studyState: FlashcardStudyState = {
	kind: "flashcard",
	cards: {
		[cards[0]!.id]: {
			lastRating: "again",
			lastReviewedAt: "2026-08-13T12:00:00.000Z",
			reviewCount: 1,
		},
		[cards[1]!.id]: {
			lastRating: "good",
			lastReviewedAt: "2026-08-13T12:00:00.000Z",
			reviewCount: 1,
		},
	},
};

describe("flashcard study queue", () => {
	it("keeps authored order for an unshuffled all-cards session", () => {
		expect(createFlashcardStudyQueue({ cards, mode: "all", shuffled: false, studyState })).toEqual(
			cards.map((card) => card.id),
		);
	});

	it("starts a missed-only session from cards whose latest rating is Again", () => {
		expect(
			createFlashcardStudyQueue({ cards, mode: "missed", shuffled: false, studyState }),
		).toEqual([cards[0]!.id]);
	});

	it("shuffles a session without mutating authored order", () => {
		const authoredOrder = cards.map((card) => card.id);
		const queue = createFlashcardStudyQueue(
			{ cards, mode: "all", shuffled: true, studyState },
			() => 0,
		);

		expect(queue).toEqual([authoredOrder[1], authoredOrder[2], authoredOrder[0]]);
		expect(cards.map((card) => card.id)).toEqual(authoredOrder);
	});

	it("identifies the authored card separately from its filtered-session position", () => {
		expect(
			getFlashcardStudyViewState({
				currentRating: "again",
				flipped: false,
				mode: "missed",
				progress: {
					gotItCount: 1,
					missedCount: 1,
					reviewedCount: 2,
					totalCards: 5,
					unreviewedCount: 3,
				},
				sessionPosition: 1,
				sessionTotal: 1,
				shuffled: false,
				sourceCardNumber: 3,
			}),
		).toEqual({
			label: "card 3",
			detail:
				"card 3 of 5, front shown, set progress: 2 of 5 reviewed (1 got it, 1 missed), session: missed cards, position 1 of 1, original order, marked no",
		});
	});
});

describe("resuming a study session after a change", () => {
	const [a, b, c] = cards.map((card) => card.id) as [string, string, string];
	const neverCalled = () => {
		throw new Error("The queue should not be reshuffled.");
	};

	it("keeps a shuffled queue's order and opens the edited card", () => {
		expect(
			resumeFlashcardStudyQueue(
				{
					cards,
					resume: { cardId: a, cardIds: [c, a, b], flipped: true, mode: "all", shuffled: true },
					studyState,
				},
				neverCalled,
			),
		).toEqual({ cardIds: [c, a, b], currentIndex: 1, flipped: true, mode: "all", shuffled: true });
	});

	it("drops a deleted card and appends cards added to an all-cards queue", () => {
		const added = { id: "c_added001" } as Flashcard;
		expect(
			resumeFlashcardStudyQueue(
				{
					cards: [cards[0]!, cards[2]!, added],
					resume: { cardId: c, cardIds: [c, b, a], mode: "all", shuffled: true },
					studyState,
				},
				neverCalled,
			),
		).toMatchObject({ cardIds: [c, a, added.id], currentIndex: 0, mode: "all" });
	});

	it("keeps a missed-only queue to its own cards", () => {
		expect(
			resumeFlashcardStudyQueue({
				cards,
				resume: { cardId: a, cardIds: [a], mode: "missed", shuffled: false },
				studyState,
			}),
		).toMatchObject({ cardIds: [a], currentIndex: 0, mode: "missed" });
	});

	it("falls back to the whole set when deleting the last missed card", () => {
		expect(
			resumeFlashcardStudyQueue({
				cards: [cards[1]!, cards[2]!],
				resume: { cardId: b, cardIds: [], mode: "missed", shuffled: false },
				studyState,
			}),
		).toEqual({ cardIds: [b, c], currentIndex: 0, flipped: false, mode: "all", shuffled: false });
	});
});

describe("binding a resume to the change that set it", () => {
	const resume = {
		cardId: cards[0]!.id,
		cardIds: [cards[0]!.id],
		mode: "all" as const,
		shuffled: false,
	};
	const v0 = "2026-12-18T10:00:00.000Z";
	const v1 = "2026-12-18T10:00:01.000Z";
	const v2 = "2026-12-18T10:00:02.000Z";
	const started = (operation: number, bound: FlashcardResumeState["bound"] = null) => ({
		bound,
		pending: { operation, resume, sinceVersion: v0 },
	});

	it("leaves the bound resume alone while a later change is pending", () => {
		const bound = { operation: 1, resume, version: v0 };
		const state = started(2, bound);

		expect(state.bound).toBe(bound);
		expect(settlePendingResume(state, 2, null)).toEqual({ bound, pending: null });
	});

	it("pins early, then re-binds to the change's own newer version", () => {
		const pinned = pinPendingResume(started(1), { cards, version: v1, readVersion: v1 });
		expect(pinned.bound).toEqual({ operation: 1, resume, version: v1 });
		expect(pinPendingResume(pinned, { cards, version: v1, readVersion: v1 })).toBe(pinned);

		expect(settlePendingResume(pinned, 1, v2)).toEqual({
			bound: { operation: 1, resume, version: v2 },
			pending: null,
		});
	});

	it("follows on to the change's own version when a collaborator's landed first", () => {
		const collaborators = pinPendingResume(started(1), { cards, version: v1, readVersion: v1 });
		const own = pinPendingResume(collaborators, { cards, version: v2, readVersion: v2 });

		expect(own.bound).toEqual({ operation: 1, resume, version: v2 });
		expect(settlePendingResume(own, 1, v2).bound?.version).toBe(v2);
	});

	it("does not pin a deletion to a version that still has the deleted card", () => {
		const deleting = {
			bound: null,
			pending: { operation: 1, removedCardId: cards[1]!.id, resume, sinceVersion: v0 },
		};

		expect(pinPendingResume(deleting, { cards, version: v1, readVersion: v1 })).toBe(deleting);
		expect(
			pinPendingResume(deleting, { cards: [cards[0]!], version: v2, readVersion: v2 }).bound
				?.version,
		).toBe(v2);
	});

	it("binds a repeated add to the version already showing its card", () => {
		const repeated = settleRepeatedChange(started(1), 1);

		expect(pinPendingResume(repeated, { cards, version: v0, readVersion: v0 })).toEqual({
			bound: { operation: 1, resume, version: v0 },
			pending: null,
		});
	});

	it("waits for a repeated add's card to arrive, then finishes", () => {
		const repeated = settleRepeatedChange(started(1), 1);
		expect(pinPendingResume(repeated, { cards: [cards[1]!], version: v0, readVersion: v0 })).toBe(
			repeated,
		);

		const arrived = pinPendingResume(repeated, { cards, version: v1, readVersion: v1 });
		expect(arrived).toEqual({ bound: { operation: 1, resume, version: v1 }, pending: null });
		expect(pinPendingResume(arrived, { cards, version: v2, readVersion: v2 })).toBe(arrived);
	});

	it("finishes a repeated add that was already pinned early", () => {
		const pinned = pinPendingResume(started(1), { cards, version: v1, readVersion: v1 });

		expect(settleRepeatedChange(pinned, 1)).toEqual({ bound: pinned.bound, pending: null });
	});

	it("does not pin to cards read at a newer version than the item", () => {
		const state = started(1);

		expect(pinPendingResume(state, { cards, readVersion: v2, version: v1 })).toBe(state);
	});

	it("keeps an early pin that is newer than a late response", () => {
		const pinned = pinPendingResume(started(1), { cards, version: v2, readVersion: v2 });

		expect(settlePendingResume(pinned, 1, v1).bound?.version).toBe(v2);
	});

	it("ignores a settle from a change that no longer owns the resume", () => {
		const state = started(2);

		expect(settlePendingResume(state, 1, null)).toBe(state);
		expect(settlePendingResume(state, 1, v1)).toBe(state);
	});

	it("waits for a newer version that contains the card", () => {
		const state = started(1);

		expect(pinPendingResume(state, { cards, version: v0, readVersion: v0 })).toBe(state);
		expect(pinPendingResume(state, { cards: [cards[1]!], version: v1, readVersion: v1 })).toBe(
			state,
		);
	});
});
