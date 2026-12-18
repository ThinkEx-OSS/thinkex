import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { getErrorMessage } from "#/lib/error-message";

import { workspacePageQueryKey } from "#/features/workspaces/cache-keys";
import { applyWorkspacePageDeltaToCache } from "#/features/workspaces/cache-page";
import {
	addFlashcardFn,
	deleteFlashcardFn,
	getFlashcardViewerFn,
	updateFlashcardFn,
	recordFlashcardStudyRatingFn,
	resetFlashcardStudyProgressFn,
} from "#/features/workspaces/flashcards/flashcard-functions";
import {
	applyFlashcardStudyRating,
	createEmptyFlashcardStudyState,
	type FlashcardStudyRating,
} from "#/features/workspaces/flashcards/flashcard-study-state";

type FlashcardViewerData = Awaited<ReturnType<typeof getFlashcardViewerFn>>;

export function flashcardViewerQueryOptions(input: {
	itemId: string;
	updatedAt: string;
	workspaceId: string;
}) {
	return queryOptions({
		queryKey: [...flashcardViewerItemQueryKey(input), input.updatedAt],
		queryFn: () =>
			getFlashcardViewerFn({
				data: { itemId: input.itemId, workspaceId: input.workspaceId },
			}),
	});
}

export function useResetFlashcardStudyProgress(input: {
	itemId: string;
	updatedAt: string;
	workspaceId: string;
}) {
	const queryClient = useQueryClient();
	const viewerQuery = flashcardViewerQueryOptions(input);
	const itemQueryKey = flashcardViewerItemQueryKey(input);
	return useMutation({
		scope: { id: `flashcard-study:${input.itemId}` },
		mutationFn: () =>
			resetFlashcardStudyProgressFn({
				data: { itemId: input.itemId, workspaceId: input.workspaceId },
			}),
		onMutate: async () => {
			await queryClient.cancelQueries({ queryKey: itemQueryKey });
			const previous = queryClient.getQueryData(viewerQuery.queryKey);
			queryClient.setQueriesData<FlashcardViewerData>({ queryKey: itemQueryKey }, (current) =>
				current ? { ...current, studyState: createEmptyFlashcardStudyState() } : current,
			);
			return { previous };
		},
		onSuccess: (studyState) => {
			queryClient.setQueriesData<FlashcardViewerData>({ queryKey: itemQueryKey }, (current) =>
				current ? { ...current, studyState } : current,
			);
		},
		onError: (_error, _variables, context) => {
			queryClient.setQueryData(viewerQuery.queryKey, context?.previous);
			void queryClient.invalidateQueries({ queryKey: itemQueryKey });
			toast.error("Your study progress could not be reset.");
		},
	});
}

export function useRecordFlashcardStudyRating(input: {
	itemId: string;
	updatedAt: string;
	workspaceId: string;
}) {
	const queryClient = useQueryClient();
	const viewerQuery = flashcardViewerQueryOptions(input);
	const itemQueryKey = flashcardViewerItemQueryKey(input);
	return useMutation({
		scope: { id: `flashcard-study:${input.itemId}` },
		mutationFn: (rating: { cardId: string; rating: FlashcardStudyRating }) =>
			recordFlashcardStudyRatingFn({
				data: { itemId: input.itemId, workspaceId: input.workspaceId, ...rating },
			}),
		onMutate: async (rating) => {
			await queryClient.cancelQueries({ queryKey: itemQueryKey });
			const previous = queryClient.getQueryData(viewerQuery.queryKey);
			queryClient.setQueriesData<FlashcardViewerData>({ queryKey: itemQueryKey }, (current) =>
				current
					? {
							...current,
							studyState: applyFlashcardStudyRating(current.studyState, {
								...rating,
								reviewedAt: new Date().toISOString(),
							}),
						}
					: current,
			);
			return { previous };
		},
		onSuccess: (studyState) => {
			queryClient.setQueriesData<FlashcardViewerData>({ queryKey: itemQueryKey }, (current) =>
				current ? { ...current, studyState } : current,
			);
		},
		onError: (_error, _rating, context) => {
			queryClient.setQueryData(viewerQuery.queryKey, context?.previous);
			void queryClient.invalidateQueries({ queryKey: itemQueryKey });
			toast.error("Your study progress could not be saved.");
		},
	});
}

/** A change's new item and workspace revision, or null when the set was left as it was. */
export type FlashcardSetChange = Awaited<ReturnType<typeof updateFlashcardFn>>;

/**
 * Adds, edits, or deletes one card. The server broadcasts the updated item to every
 * open view; applying it here as well keeps this view from waiting on that.
 */
export function useEditFlashcardSet(input: { itemId: string; workspaceId: string }) {
	const queryClient = useQueryClient();
	const applyChange = (change: FlashcardSetChange) => {
		if (!change) return;
		applyWorkspacePageDeltaToCache(queryClient, {
			type: "workspace.items.upserted",
			workspaceId: input.workspaceId,
			revision: change.revision,
			items: [change.item],
		});
	};
	const addCard = useMutation({
		scope: { id: `flashcard-edit:${input.itemId}` },
		mutationFn: (card: { back: string; cardId: string; front: string }) =>
			addFlashcardFn({ data: { ...input, ...card } }),
		onSuccess: (change) => {
			applyChange(change);
			// No change means an earlier try already added the card. Its broadcast
			// may have been missed, so fetch the set rather than trust this view.
			if (!change) {
				void queryClient.invalidateQueries({
					queryKey: workspacePageQueryKey(input.workspaceId),
				});
			}
		},
		onError: (error) => toast.error(getErrorMessage(error, "The card could not be added.")),
	});
	const updateCard = useMutation({
		scope: { id: `flashcard-edit:${input.itemId}` },
		mutationFn: (card: { back?: string; cardId: string; front?: string; revision: string }) =>
			updateFlashcardFn({ data: { ...input, ...card } }),
		onSuccess: applyChange,
		onError: (error) => toast.error(getErrorMessage(error, "The card could not be saved.")),
	});
	const deleteCard = useMutation({
		scope: { id: `flashcard-edit:${input.itemId}` },
		mutationFn: (card: { cardId: string; revision: string }) =>
			deleteFlashcardFn({ data: { ...input, ...card } }),
		onSuccess: applyChange,
		onError: (error) => toast.error(getErrorMessage(error, "The card could not be deleted.")),
	});
	return { addCard, deleteCard, updateCard };
}

function flashcardViewerItemQueryKey(input: { itemId: string; workspaceId: string }) {
	return ["workspace-flashcards", input.workspaceId, input.itemId] as const;
}
