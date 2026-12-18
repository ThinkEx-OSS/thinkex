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

/** Adds a card a person wrote to the end of the set. The client mints its ID so it can open the new card. */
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
		return await changeFlashcardSet(data, (content) => addFlashcard(content, card));
	});

/** Rewrites the sides a person changed; an omitted side keeps its formatting. */
export const updateFlashcardFn = createServerFn({ method: "POST" })
	.validator(
		flashcardItemInputSchema
			.extend({
				back: flashcardSideTextSchema.optional(),
				cardId: workspaceEntryIdSchema,
				front: flashcardSideTextSchema.optional(),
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
			updateFlashcard(content, data.cardId, sides),
		);
	});

export const deleteFlashcardFn = createServerFn({ method: "POST" })
	.validator(flashcardItemInputSchema.extend({ cardId: workspaceEntryIdSchema }))
	.handler(async ({ data }) =>
		changeFlashcardSet(data, (content) => deleteFlashcard(content, data.cardId)),
	);

async function changeFlashcardSet(
	input: z.infer<typeof flashcardItemInputSchema>,
	change: (content: FlashcardSetContent) => FlashcardSetContent,
) {
	const { env } = await import("cloudflare:workers");
	const { item, revision } = await updateFlashcardSet(
		env,
		{
			actorUserId: await getCurrentUserId(),
			itemId: input.itemId,
			workspaceId: input.workspaceId,
		},
		(content) => ({ changed: true, content: change(content), result: null }),
	);
	if (!item || revision === null) throw new Error("The flashcard set did not change.");
	return { item, revision };
}
