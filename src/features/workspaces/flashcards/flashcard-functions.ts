import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { workspaceEntryIdSchema } from "#/features/workspaces/locations/workspace-location";

import {
	createFlashcardSideFromText,
	type FlashcardSetContent,
} from "#/features/workspaces/flashcards/flashcard-content";
import {
	addFlashcard,
	deleteFlashcard,
	updateFlashcard,
} from "#/features/workspaces/flashcards/flashcard-edits";
import { updateFlashcardSet } from "#/features/workspaces/flashcards/flashcard-persistence";
import {
	readFlashcardViewer,
	recordFlashcardStudyRating,
	resetFlashcardStudyProgress,
} from "#/features/workspaces/flashcards/flashcard-study-persistence";
import { flashcardStudyRatingSchema } from "#/features/workspaces/flashcards/flashcard-study-state";
import { getCurrentUserId } from "#/features/workspaces/server/permissions";

const flashcardItemInputSchema = z.object({
	itemId: z.string().min(1),
	workspaceId: z.string().min(1),
});

const flashcardSideTextSchema = z.string().trim().min(1).max(4_000);
/** A card as the editor saw it, from `createFlashcardRevision`. */
const revisionSchema = z.string().min(1).max(64);

export const getFlashcardViewerFn = createServerFn({ method: "GET" })
	.validator(flashcardItemInputSchema)
	.handler(async ({ data }) => {
		return await readFlashcardViewer({ ...data, userId: await getCurrentUserId() });
	});

export const recordFlashcardStudyRatingFn = createServerFn({ method: "POST" })
	.validator(
		flashcardItemInputSchema.extend({
			cardId: workspaceEntryIdSchema,
			rating: flashcardStudyRatingSchema,
		}),
	)
	.handler(async ({ data }) =>
		recordFlashcardStudyRating({ ...data, userId: await getCurrentUserId() }),
	);

export const resetFlashcardStudyProgressFn = createServerFn({ method: "POST" })
	.validator(flashcardItemInputSchema)
	.handler(async ({ data }) =>
		resetFlashcardStudyProgress({ ...data, userId: await getCurrentUserId() }),
	);

/**
 * Adds a card a person wrote to the end of the set. The client mints its ID,
 * so it can open the new card and a retry of the same card is not a duplicate.
 */
export const addFlashcardFn = createServerFn({ method: "POST" })
	.validator(
		flashcardItemInputSchema.extend({
			back: flashcardSideTextSchema,
			cardId: workspaceEntryIdSchema,
			front: flashcardSideTextSchema,
		}),
	)
	.handler(async ({ data }) => {
		const card = {
			id: data.cardId,
			front: createFlashcardSideFromText(data.front),
			back: createFlashcardSideFromText(data.back),
		};
		// Null means this exact card was already added: a retry of a request
		// whose response was lost.
		return await changeFlashcardSet(data, (content) => addFlashcard(content, card));
	});

/**
 * Rewrites the sides a person changed; an omitted side keeps its formatting.
 * Returns null when the new text matches what the card already holds.
 */
export const updateFlashcardFn = createServerFn({ method: "POST" })
	.validator(
		flashcardItemInputSchema
			.extend({
				back: flashcardSideTextSchema.optional(),
				cardId: workspaceEntryIdSchema,
				front: flashcardSideTextSchema.optional(),
				revision: revisionSchema,
			})
			.refine((value) => value.front !== undefined || value.back !== undefined, {
				message: "Provide a new front or back.",
			}),
	)
	.handler(async ({ data }) => {
		const sides = {
			...(data.front === undefined ? {} : { front: createFlashcardSideFromText(data.front) }),
			...(data.back === undefined ? {} : { back: createFlashcardSideFromText(data.back) }),
		};
		return await changeFlashcardSet(data, (content) =>
			updateFlashcard(content, { cardId: data.cardId, revision: data.revision, sides }),
		);
	});

export const deleteFlashcardFn = createServerFn({ method: "POST" })
	.validator(
		flashcardItemInputSchema.extend({ cardId: workspaceEntryIdSchema, revision: revisionSchema }),
	)
	.handler(async ({ data }) => {
		const change = await changeFlashcardSet(data, (content) =>
			deleteFlashcard(content, { cardId: data.cardId, revision: data.revision }),
		);
		if (!change) throw new Error("The card could not be deleted.");
		return change;
	});

async function changeFlashcardSet(
	input: z.infer<typeof flashcardItemInputSchema>,
	change: (content: FlashcardSetContent) => FlashcardSetContent | Promise<FlashcardSetContent>,
) {
	const { env } = await import("cloudflare:workers");
	const { item, revision } = await updateFlashcardSet(
		env,
		{
			actorUserId: await getCurrentUserId(),
			itemId: input.itemId,
			workspaceId: input.workspaceId,
		},
		async (content) => {
			const next = await change(content);
			// An identical result is not a change: publishing it would bump the
			// workspace revision and restart every open study session for nothing.
			return {
				changed: JSON.stringify(next) !== JSON.stringify(content),
				content: next,
				result: null,
			};
		},
	);
	return item && revision !== null ? { item, revision } : null;
}
