import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { domAnimation, LazyMotion, m, MotionConfig } from "motion/react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { sendComposerPrompt } from "#/features/workspaces/composer/workspace-composer-actions";
import {
	StudyProgressStrip,
	type StudyProgressTone,
} from "#/features/workspaces/components/study/StudyProgressStrip";
import { StudyRichText } from "#/features/workspaces/components/study/StudyRichText";
import {
	StudyAiActionButton,
	StudyNavButton,
	useStudySessionFocus,
} from "#/features/workspaces/components/study/StudySessionControls";
import { StudyToolbar } from "#/features/workspaces/components/study/StudyToolbar";
import { useWorkspaceItemToolbar } from "#/features/workspaces/components/WorkspaceItemToolbarSlot";
import {
	FlashcardCardDialog,
	type FlashcardCardDialogTarget,
} from "#/features/workspaces/components/flashcards/FlashcardCardDialog";
import { useWorkspaceMutationAccess } from "#/features/workspaces/components/workspace-mutation-access";
import type { TiptapDocumentJson } from "#/features/workspaces/documents/tiptap-document";
import {
	flashcardViewerQueryOptions,
	type FlashcardSetChange,
	useEditFlashcardSet,
	useRecordFlashcardStudyRating,
	useResetFlashcardStudyProgress,
} from "#/features/workspaces/flashcards/flashcard-queries";
import {
	summarizeFlashcardStudyProgress,
	type FlashcardStudyRating,
	type FlashcardStudyState,
} from "#/features/workspaces/flashcards/flashcard-study-state";
import {
	createFlashcardStudyQueue,
	getFlashcardStudyViewState,
	resumeFlashcardStudyQueue,
	type FlashcardSessionResume,
	type FlashcardStudyMode,
} from "#/features/workspaces/flashcards/flashcard-study-session";
import {
	createFlashcardRevision,
	readFlashcardSideAsText,
	type Flashcard,
} from "#/features/workspaces/flashcards/flashcard-content";
import type { WorkspaceItem } from "#/features/workspaces/contracts";
import { createWorkspaceEntryId } from "#/features/workspaces/locations/workspace-location";
import { useWorkspaceRevealRequest } from "#/features/workspaces/locations/workspace-location-context";
import { useWorkspaceUiStore } from "#/features/workspaces/state/workspace-ui-store";
import { isRecord } from "#/lib/record";
import { cn } from "#/lib/utils";

import "./flashcard-viewer.css";

interface FlashcardSessionState {
	cardIds: string[];
	currentIndex: number;
	flipped: boolean;
	mode: FlashcardStudyMode;
	ratingFeedback: FlashcardStudyRating | null;
	shuffled: boolean;
}

/** A resume this view is waiting to apply once its own change lands. */
interface PendingFlashcardResume extends FlashcardSessionResume {
	/** The local change that set this resume; only that change may settle it. */
	operation: number;
	/** The set version the change started from; the resume waits for a newer one. */
	sinceVersion: string;
	/**
	 * The set version whose session this resume applies to. Pinned early to the
	 * first newer version that fits, then re-pinned to the version the change
	 * itself produced, in case a collaborator's version landed first.
	 */
	appliedAt?: string;
}

/** The session's queue and position, minus which card to open. */
type FlashcardSessionQueue = Omit<FlashcardSessionResume, "cardId">;

interface FlashcardCardEditing {
	onAdd: (queue: FlashcardSessionQueue) => void;
	onDelete: (request: FlashcardDeleteRequest & { card: Flashcard }) => void;
	onEdit: (request: { card: Flashcard; cardNumber: number; queue: FlashcardSessionQueue }) => void;
}

interface FlashcardCardDialogState {
	/**
	 * For an add: the new card's ID, kept for the dialog's lifetime so a retry
	 * after a lost response resends the same card instead of a duplicate.
	 */
	addCardId?: string;
	/** The card being edited: the text its sides opened with, and its revision. */
	editing?: { back: string; cardId: string; front: string; revision: string };
	queue: FlashcardSessionQueue;
	target: FlashcardCardDialogTarget;
}

interface FlashcardDeleteRequest {
	cardId: string;
	cardNumber: number;
	resume: FlashcardSessionResume;
}

export function FlashcardViewer({
	itemPath,
	item,
	viewInstanceId,
}: {
	itemPath: string;
	item: WorkspaceItem;
	viewInstanceId: string;
}) {
	const queryInput = {
		itemId: item.id,
		updatedAt: item.updatedAt,
		workspaceId: item.workspaceId,
	};
	const { data, error, isPending } = useQuery(flashcardViewerQueryOptions(queryInput));
	const { capabilities } = useWorkspaceMutationAccess();
	const { addCard, deleteCard, updateCard } = useEditFlashcardSet({
		itemId: item.id,
		workspaceId: item.workspaceId,
	});
	const [resume, setResume] = useState<PendingFlashcardResume | null>(null);
	const [cardDialog, setCardDialog] = useState<FlashcardCardDialogState | null>(null);
	const [deleteRequest, setDeleteRequest] = useState<FlashcardDeleteRequest | null>(null);
	const [isConfirmingDelete, setIsConfirmingDelete] = useState<{ revision: string } | null>(null);
	const lastOperation = useRef(0);
	// Pin a resume to the first version of the set it fits, so the session that
	// mounts for that version picks it up and later versions start fresh.
	if (
		resume &&
		resume.appliedAt === undefined &&
		data &&
		isResumeReady(resume, data.cards, item.updatedAt)
	) {
		setResume({ ...resume, appliedAt: item.updatedAt });
	}
	const activeResume = resume?.appliedAt === item.updatedAt ? resume : null;
	const startResume = (next: FlashcardSessionResume) => {
		lastOperation.current += 1;
		const operation = lastOperation.current;
		setResume({ ...next, operation, sinceVersion: item.updatedAt });
		return operation;
	};
	/** `change` is the change's result: its new version, null for no change, undefined on error. */
	const settleResume = (operation: number, change: FlashcardSetChange | undefined) =>
		setResume((current) => {
			if (current?.operation !== operation) return current;
			if (change) return { ...current, appliedAt: change.item.updatedAt };
			return current.appliedAt === undefined ? null : current;
		});
	const editing = useMemo<FlashcardCardEditing | undefined>(
		() =>
			capabilities.canMutateContent
				? {
						onAdd: (queue) =>
							setCardDialog({
								addCardId: createWorkspaceEntryId("c"),
								queue,
								target: { kind: "add" },
							}),
						// Revisions are taken as the editor first sees the card, so a save
						// never waits on hashing and always checks against what was shown.
						onEdit: ({ card, cardNumber, queue }) => {
							const front = readFlashcardSideAsText(card.front);
							const back = readFlashcardSideAsText(card.back);
							void createFlashcardRevision(card).then((revision) =>
								setCardDialog({
									editing: { back: back.text, cardId: card.id, front: front.text, revision },
									queue,
									target: { back, cardNumber, front, kind: "edit" },
								}),
							);
						},
						onDelete: ({ card, ...request }) => {
							void createFlashcardRevision(card).then((revision) => {
								setDeleteRequest(request);
								setIsConfirmingDelete({ revision });
							});
						},
					}
				: undefined,
		[capabilities.canMutateContent],
	);

	const dialogs = editing ? (
		<>
			<FlashcardCardDialog
				pending={addCard.isPending || updateCard.isPending}
				target={cardDialog?.target ?? null}
				onClose={() => setCardDialog(null)}
				onSubmit={({ back, front }) => {
					if (!cardDialog || addCard.isPending || updateCard.isPending) return;
					const { addCardId, editing: original, queue } = cardDialog;
					if (addCardId) {
						const operation = startResume({
							...queue,
							cardId: addCardId,
							cardIds: [...queue.cardIds, addCardId],
							flipped: false,
						});
						addCard.mutate(
							{ back, cardId: addCardId, front },
							{
								onSuccess: (change) => {
									setCardDialog(null);
									settleResume(operation, change);
								},
								onError: () => settleResume(operation, undefined),
							},
						);
						return;
					}
					if (!original) return;
					const changes = {
						...(front === original.front ? {} : { front }),
						...(back === original.back ? {} : { back }),
					};
					if (changes.front === undefined && changes.back === undefined) {
						setCardDialog(null);
						return;
					}
					const operation = startResume({ ...queue, cardId: original.cardId });
					updateCard.mutate(
						{ ...changes, cardId: original.cardId, revision: original.revision },
						{
							onSuccess: (change) => {
								setCardDialog(null);
								settleResume(operation, change);
							},
							onError: () => settleResume(operation, undefined),
						},
					);
				}}
			/>
			<AlertDialog
				open={isConfirmingDelete !== null}
				onOpenChange={(open) => {
					if (!open) setIsConfirmingDelete(null);
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete card {deleteRequest?.cardNumber}?</AlertDialogTitle>
						<AlertDialogDescription>
							This removes the card from the set for everyone who studies it.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Keep card</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							onClick={() => {
								const confirmed = isConfirmingDelete;
								setIsConfirmingDelete(null);
								if (!deleteRequest || !confirmed) return;
								const operation = startResume(deleteRequest.resume);
								deleteCard.mutate(
									{ cardId: deleteRequest.cardId, revision: confirmed.revision },
									{
										onSuccess: (change) => settleResume(operation, change),
										onError: () => settleResume(operation, undefined),
									},
								);
							}}
						>
							Delete card
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	) : null;

	return (
		<>
			{isPending ? (
				<FlashcardViewerSkeleton />
			) : error || !data ? (
				<div className="flex h-full items-center justify-center p-6 text-center text-muted-foreground">
					Could not load these flashcards.
				</div>
			) : (
				<FlashcardStudySession
					// A resume bound after this version mounted (its broadcast beat the
					// response) changes the key, remounting the session onto the resume.
					key={`${item.id}:${item.updatedAt}${activeResume ? `:${activeResume.operation}` : ""}`}
					cards={data.cards}
					editing={editing}
					itemPath={itemPath}
					resume={activeResume}
					studyState={data.studyState}
					item={item}
					viewInstanceId={viewInstanceId}
				/>
			)}
			{dialogs}
		</>
	);
}

function isResumeReady(resume: PendingFlashcardResume, cards: Flashcard[], currentVersion: string) {
	return currentVersion !== resume.sinceVersion && cards.some((card) => card.id === resume.cardId);
}

function createInitialSession(input: {
	cards: Flashcard[];
	resume: FlashcardSessionResume | null;
	studyState: FlashcardStudyState;
}): FlashcardSessionState {
	const { cards, resume, studyState } = input;
	if (resume) {
		return { ...resumeFlashcardStudyQueue({ cards, resume, studyState }), ratingFeedback: null };
	}
	return {
		cardIds: createFlashcardStudyQueue({ cards, mode: "all", shuffled: false, studyState }),
		currentIndex: 0,
		flipped: false,
		mode: "all",
		ratingFeedback: null,
		shuffled: false,
	};
}

function FlashcardStudySession({
	cards,
	editing,
	itemPath,
	resume,
	studyState,
	item,
	viewInstanceId,
}: {
	cards: Flashcard[];
	editing: FlashcardCardEditing | undefined;
	itemPath: string;
	resume: FlashcardSessionResume | null;
	studyState: FlashcardStudyState;
	item: WorkspaceItem;
	viewInstanceId: string;
}) {
	const [session, setSession] = useState<FlashcardSessionState>(() =>
		createInitialSession({ cards, resume, studyState }),
	);
	const { cardIds: studyCardIds, currentIndex, flipped, mode, ratingFeedback, shuffled } = session;
	const settling = ratingFeedback !== null;
	const cardsById = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
	const studyCards = useMemo(
		() => getStudyCards(studyCardIds, cardsById),
		[cardsById, studyCardIds],
	);
	const currentCard = studyCards[currentIndex];
	const sourceCardNumber = currentCard
		? cards.findIndex((card) => card.id === currentCard.id) + 1
		: 0;
	const sessionProgress = useMemo(
		() =>
			summarizeFlashcardStudyProgress(
				studyCards.map((card) => card.id),
				studyState,
			),
		[studyCards, studyState],
	);
	const studyProgress = useMemo(
		() =>
			summarizeFlashcardStudyProgress(
				cards.map((card) => card.id),
				studyState,
			),
		[cards, studyState],
	);
	const currentRating = currentCard ? studyState.cards[currentCard.id]?.lastRating : undefined;
	const clearItemViewState = useWorkspaceUiStore((state) => state.clearItemViewState);
	const setItemViewState = useWorkspaceUiStore((state) => state.setItemViewState);
	const { complete: completeRevealRequest, request: revealRequest } = useWorkspaceRevealRequest(
		viewInstanceId,
		"flashcard",
	);
	const recordRating = useRecordFlashcardStudyRating({
		itemId: item.id,
		updatedAt: item.updatedAt,
		workspaceId: item.workspaceId,
	});
	const { isPending: isResetting, mutate: resetProgress } = useResetFlashcardStudyProgress({
		itemId: item.id,
		updatedAt: item.updatedAt,
		workspaceId: item.workspaceId,
	});
	const startSession = useCallback(
		(nextMode: FlashcardStudyMode, nextShuffled: boolean) => {
			setSession({
				cardIds: createFlashcardStudyQueue({
					cards,
					mode: nextMode,
					shuffled: nextShuffled,
					studyState,
				}),
				currentIndex: 0,
				flipped: false,
				mode: nextMode,
				ratingFeedback: null,
				shuffled: nextShuffled,
			});
		},
		[cards, studyState],
	);
	const changeMode = useCallback(
		(nextMode: FlashcardStudyMode) => startSession(nextMode, shuffled),
		[shuffled, startSession],
	);
	const toggleShuffle = useCallback(
		() => startSession(mode, !shuffled),
		[mode, shuffled, startSession],
	);
	const resetStudyProgress = useCallback(() => {
		startSession("all", false);
		resetProgress();
	}, [resetProgress, startSession]);
	const entryActions = useMemo(() => {
		if (!editing) return undefined;
		const queue = { cardIds: studyCardIds, mode, shuffled };
		return {
			addLabel: "Add card",
			deleteLabel: "Delete card",
			deleteUnavailableReason:
				cards.length <= 1
					? "A set needs at least one card"
					: currentCard === undefined
						? "Open a card to delete it"
						: undefined,
			editLabel: "Edit card",
			editUnavailableReason: currentCard === undefined ? "Open a card to edit it" : undefined,
			onAdd: () => editing.onAdd(queue),
			onEdit: () => {
				if (currentCard === undefined) return;
				editing.onEdit({
					card: currentCard,
					cardNumber: sourceCardNumber,
					queue: { ...queue, flipped },
				});
			},
			onDelete: () => {
				if (currentCard === undefined) return;
				editing.onDelete({
					card: currentCard,
					cardId: currentCard.id,
					cardNumber: sourceCardNumber,
					resume: getResumeAfterDeleting(currentCard.id, cards, queue, currentIndex),
				});
			},
		};
	}, [
		cards,
		currentCard,
		currentIndex,
		editing,
		flipped,
		mode,
		shuffled,
		sourceCardNumber,
		studyCardIds,
	]);
	const toolbar = useMemo(
		() => (
			<StudyToolbar
				canReset={studyProgress.reviewedCount > 0}
				entryActions={entryActions}
				isResetting={isResetting}
				labels={{
					allLabel: "All cards",
					mobileLabel: "Flashcard study options",
					resetAriaLabel: "Reset flashcard progress",
					resetDescription:
						"This clears every saved response for this set. The cards themselves will not change.",
					resetTitle: "Reset flashcard progress?",
				}}
				missedCount={studyProgress.missedCount}
				mode={mode}
				shuffled={shuffled}
				onModeChange={changeMode}
				onReset={resetStudyProgress}
				onShuffleToggle={toggleShuffle}
			/>
		),
		[
			changeMode,
			entryActions,
			isResetting,
			mode,
			resetStudyProgress,
			shuffled,
			studyProgress.missedCount,
			studyProgress.reviewedCount,
			toggleShuffle,
		],
	);
	useWorkspaceItemToolbar(viewInstanceId, toolbar);
	useEffect(() => {
		if (!currentCard) return;
		setItemViewState(item.workspaceId, viewInstanceId, {
			itemId: item.id,
			...getFlashcardStudyViewState({
				currentRating,
				flipped,
				mode,
				progress: studyProgress,
				sessionPosition: currentIndex + 1,
				sessionTotal: studyCards.length,
				shuffled,
				sourceCardNumber,
			}),
		});
	}, [
		currentCard,
		currentIndex,
		currentRating,
		flipped,
		item.id,
		item.workspaceId,
		mode,
		setItemViewState,
		shuffled,
		sourceCardNumber,
		studyProgress,
		studyCards.length,
		viewInstanceId,
	]);
	useEffect(
		() => () => clearItemViewState(item.workspaceId, viewInstanceId),
		[clearItemViewState, item.workspaceId, viewInstanceId],
	);
	useEffect(() => {
		if (!revealRequest) return;
		let nextCardIds = studyCardIds;
		let cardIndex = nextCardIds.indexOf(revealRequest.location.cardId);
		if (cardIndex < 0 && cardsById.has(revealRequest.location.cardId)) {
			nextCardIds = createFlashcardStudyQueue({ cards, mode: "all", shuffled, studyState });
			cardIndex = nextCardIds.indexOf(revealRequest.location.cardId);
		}
		let cancelled = false;
		queueMicrotask(() => {
			if (cancelled) return;
			if (cardIndex >= 0) {
				setSession((current) => ({
					...current,
					cardIds: nextCardIds,
					currentIndex: cardIndex,
					flipped: false,
					mode: nextCardIds === studyCardIds ? mode : "all",
					ratingFeedback: null,
				}));
			}
			completeRevealRequest(revealRequest, cardIndex >= 0);
		});
		return () => {
			cancelled = true;
		};
	}, [
		cards,
		cardsById,
		completeRevealRequest,
		revealRequest,
		shuffled,
		studyCardIds,
		studyState,
		mode,
	]);
	if (cards.length === 0) {
		return (
			<div className="flex h-full items-center justify-center p-6 text-center">
				<div className="space-y-1">
					<h2 className="font-medium">No cards yet</h2>
					<p className="text-sm text-muted-foreground">Ask AI to add cards to this set.</p>
				</div>
			</div>
		);
	}
	if (studyCards.length === 0) {
		return (
			<div className="flex h-full items-center justify-center p-6 text-center">
				<div className="space-y-3">
					<div className="space-y-1">
						<h2 className="font-medium">No missed cards</h2>
						<p className="text-sm text-muted-foreground">Nothing needs another pass right now.</p>
					</div>
					<Button variant="outline" onClick={() => changeMode("all")}>
						Study all cards
					</Button>
				</div>
			</div>
		);
	}

	if (!currentCard) return null;

	const goTo = (nextIndex: number) => {
		if (settling || nextIndex < 0 || nextIndex >= studyCards.length || nextIndex === currentIndex) {
			return;
		}
		setSession((current) => ({
			...current,
			currentIndex: nextIndex,
			flipped: false,
			ratingFeedback: null,
		}));
	};

	const rate = (rating: FlashcardStudyRating) => {
		if (settling) return;
		const cardId = currentCard.id;
		recordRating.mutate(
			{ cardId, rating },
			{
				onError: () =>
					setSession((current) => {
						const failedIndex = current.cardIds.indexOf(cardId);
						return {
							...current,
							...(failedIndex < 0 ? {} : { currentIndex: failedIndex }),
							flipped: false,
							ratingFeedback: null,
						};
					}),
			},
		);
		setSession((current) => ({
			...current,
			ratingFeedback: rating,
		}));
	};
	const finishRatingAnimation = () => {
		setSession((current) => {
			if (!current.ratingFeedback) return current;
			const hasNextCard = current.currentIndex < current.cardIds.length - 1;
			return {
				...current,
				currentIndex: hasNextCard ? current.currentIndex + 1 : current.currentIndex,
				flipped: false,
				ratingFeedback: null,
			};
		});
	};
	const flipCard = () => {
		if (!settling) setSession((current) => ({ ...current, flipped: !current.flipped }));
	};

	return (
		<FlashcardStudySurface
			currentCard={currentCard}
			currentIndex={currentIndex}
			currentRating={currentRating}
			itemPath={itemPath}
			flipped={flipped}
			gotItCount={sessionProgress.gotItCount}
			item={item}
			missedCount={sessionProgress.missedCount}
			onFlip={flipCard}
			onGoTo={goTo}
			onRate={rate}
			onRatingAnimationComplete={finishRatingAnimation}
			ratingFeedback={ratingFeedback}
			sourceCardNumber={sourceCardNumber}
			studyCards={studyCards}
			studyState={studyState}
		/>
	);
}

function FlashcardStudySurface({
	currentCard,
	currentIndex,
	currentRating,
	itemPath,
	flipped,
	gotItCount,
	item,
	missedCount,
	onFlip,
	onGoTo,
	onRate,
	onRatingAnimationComplete,
	ratingFeedback,
	sourceCardNumber,
	studyCards,
	studyState,
}: {
	currentCard: Flashcard;
	currentIndex: number;
	currentRating: FlashcardStudyRating | undefined;
	itemPath: string;
	flipped: boolean;
	gotItCount: number;
	item: WorkspaceItem;
	missedCount: number;
	onFlip: () => void;
	onGoTo: (index: number) => void;
	onRate: (rating: FlashcardStudyRating) => void;
	onRatingAnimationComplete: () => void;
	ratingFeedback: FlashcardStudyRating | null;
	sourceCardNumber: number;
	studyCards: Flashcard[];
	studyState: FlashcardStudyState;
}) {
	const sectionRef = useStudySessionFocus(currentCard.id);
	const settling = ratingFeedback !== null;
	const nextCard = ratingFeedback ? studyCards[currentIndex + 1] : undefined;
	const isLastCardRating = ratingFeedback !== null && !nextCard;
	const ratingDirection = ratingFeedback === "again" ? -1 : 1;
	const ratingAnimation = ratingFeedback
		? nextCard
			? {
					x: ratingDirection * 148,
					y: 126,
					rotate: ratingDirection * 7,
					scale: 0.42,
					opacity: 0,
				}
			: {
					x: 0,
					y: 0,
					rotate: 0,
					scale: [1, 0.96, 1.015, 1],
					opacity: 1,
				}
		: { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 };
	const ratingAnticipation =
		ratingFeedback && nextCard
			? { x: ratingDirection * 12, rotate: ratingDirection * 3 }
			: { x: 0, y: 0, rotate: 0 };
	const ratingRing =
		ratingFeedback === "again"
			? "inset 0 0 0 5px color-mix(in srgb, var(--color-red-500) 62%, transparent)"
			: "inset 0 0 0 5px color-mix(in srgb, var(--color-emerald-500) 62%, transparent)";

	return (
		<LazyMotion features={domAnimation}>
			<MotionConfig reducedMotion="user">
				<section
					ref={sectionRef}
					className="flex h-full min-h-0 flex-col bg-background px-4 py-5 sm:px-8 sm:py-7"
					aria-label={`${item.name} study session`}
					onKeyDown={(event) => {
						const isTypingTarget = Boolean(
							(event.target as HTMLElement).closest("input, textarea, select"),
						);
						if (isTypingTarget) return;
						if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
							event.preventDefault();
							onGoTo(currentIndex + (event.key === "ArrowLeft" ? -1 : 1));
						} else if (event.key === " " && !(event.target as HTMLElement).closest("button, a")) {
							event.preventDefault();
							onFlip();
						}
					}}
					tabIndex={0}
				>
					<div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-4">
						<div className="relative min-h-72 flex-1 rounded-2xl sm:min-h-96">
							{nextCard ? (
								<m.div
									aria-hidden="true"
									className="workspace-flashcard absolute inset-0 rounded-2xl"
									initial={{ y: 8, scale: 0.96 }}
									animate={{ y: 0, scale: 1 }}
									transition={{
										type: "spring",
										visualDuration: 0.5,
										bounce: 0.05,
									}}
								>
									<FlashcardFace label="Front" content={nextCard.front} action={null} />
								</m.div>
							) : null}
							<m.div
								key={currentCard.id}
								className="workspace-flashcard group absolute inset-0 z-[1] cursor-pointer rounded-2xl"
								initial={false}
								animate={ratingAnimation}
								transition={
									isLastCardRating
										? { duration: 0.65, times: [0, 0.3, 0.65, 1], ease: "easeInOut" }
										: ratingFeedback
											? {
													type: "spring",
													visualDuration: 0.58,
													bounce: 0.05,
													delay: 0.28,
													rotate: {
														type: "spring",
														visualDuration: 0.4,
														bounce: 0.06,
														delay: 0.28,
													},
													scale: {
														type: "spring",
														visualDuration: 0.32,
														bounce: 0.02,
														delay: 0.28,
													},
													opacity: { type: "tween", duration: 0.36, delay: 0.4, ease: "easeOut" },
												}
											: { duration: 0 }
								}
								style={{
									transformOrigin: isLastCardRating
										? "center"
										: ratingDirection < 0
											? "bottom left"
											: "bottom right",
								}}
								onUpdate={(latest) => {
									if (
										ratingFeedback &&
										typeof latest.opacity === "number" &&
										latest.opacity <= 0.08
									) {
										onRatingAnimationComplete();
									}
								}}
								onAnimationComplete={() => {
									if (isLastCardRating) onRatingAnimationComplete();
								}}
								onClick={(event) => {
									if ((event.target as HTMLElement).closest("button, a")) return;
									onFlip();
								}}
							>
								<m.div
									className="absolute inset-0"
									initial={false}
									animate={ratingAnticipation}
									transition={
										ratingFeedback && nextCard
											? { type: "spring", visualDuration: 0.22, bounce: 0.1 }
											: { duration: 0 }
									}
									style={{ transformOrigin: "center" }}
								>
									<m.div
										aria-hidden="true"
										className="pointer-events-none absolute inset-0 z-10 rounded-2xl"
										initial={false}
										animate={{
											opacity: isLastCardRating ? [0, 1, 1, 0] : ratingFeedback ? 0.8 : 0,
										}}
										transition={
											isLastCardRating
												? { duration: 0.65, times: [0, 0.2, 0.65, 1], ease: "easeOut" }
												: { duration: ratingFeedback ? 0.16 : 0, ease: "easeOut" }
										}
										style={{ boxShadow: ratingRing }}
									/>
									<m.div
										className={cn("workspace-flashcard-inner", flipped && "is-flipped")}
										initial={false}
										animate={{ rotateY: flipped ? 180 : 0 }}
										transition={{ type: "spring", visualDuration: 0.4, bounce: 0.08 }}
									>
										<FlashcardFace
											active={!flipped}
											label="Front"
											content={currentCard.front}
											action={
												<StudyAiActionButton
													className="absolute top-4 right-4 z-10"
													label="Hint"
													onSend={() =>
														sendComposerPrompt(
															item.workspaceId,
															`Give me a helpful hint for card ${sourceCardNumber} in “${itemPath}” without revealing the answer.`,
														)
													}
												/>
											}
										/>
										<FlashcardFace
											active={flipped}
											back
											label="Back"
											content={currentCard.back}
											action={
												<StudyAiActionButton
													className="absolute top-4 right-4 z-10"
													label="Explain"
													onSend={() =>
														sendComposerPrompt(
															item.workspaceId,
															`Explain the answer to card ${sourceCardNumber} in “${itemPath}” clearly and concisely.`,
														)
													}
												/>
											}
										/>
									</m.div>
								</m.div>
							</m.div>
						</div>

						<div className="space-y-3">
							<StudyProgressStrip
								ariaLabel={`${gotItCount} got it, ${missedCount} missed, ${studyCards.length - gotItCount - missedCount} not reviewed`}
								currentIndex={currentIndex}
								onSelect={onGoTo}
								segments={studyCards.map((card, index) => {
									const { label, tone } = describeFlashcardRating(
										studyState.cards[card.id]?.lastRating,
									);
									return { id: card.id, label: `Card ${index + 1}: ${label}`, tone };
								})}
							/>
							<div className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
								<span className="justify-self-start text-xs text-muted-foreground tabular-nums sm:text-sm">
									{gotItCount + missedCount} reviewed
								</span>
								<div className="col-start-2 flex items-center justify-center gap-1 sm:gap-2">
									<StudyNavButton
										direction="previous"
										noun="card"
										disabled={settling || currentIndex === 0}
										onClick={() => onGoTo(currentIndex - 1)}
									/>
									<Button
										variant="outline"
										aria-label="Review again"
										aria-pressed={currentRating === "again"}
										title="Review again"
										disabled={settling}
										className={cn(
											"h-11 gap-2 rounded-xl px-5 text-sm font-medium [&_svg]:size-4.5 sm:h-12 sm:px-6 sm:text-base sm:[&_svg]:size-5",
											"border-red-500/30 text-red-600 hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400",
											currentRating === "again" && "bg-red-500/10",
										)}
										onClick={() => onRate("again")}
									>
										<X /> No
									</Button>
									<Button
										variant="outline"
										aria-label="Got it"
										aria-pressed={currentRating !== undefined && currentRating !== "again"}
										title="Got it"
										disabled={settling}
										className={cn(
											"h-11 gap-2 rounded-xl px-5 text-sm font-medium [&_svg]:size-4.5 sm:h-12 sm:px-6 sm:text-base sm:[&_svg]:size-5",
											"border-emerald-500/30 text-emerald-600 hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400",
											currentRating !== undefined &&
												currentRating !== "again" &&
												"bg-emerald-500/10",
										)}
										onClick={() => onRate("good")}
									>
										<Check /> Yes
									</Button>
									<StudyNavButton
										direction="next"
										noun="card"
										disabled={settling || currentIndex === studyCards.length - 1}
										onClick={() => onGoTo(currentIndex + 1)}
									/>
								</div>
								<span className="col-start-3 justify-self-end text-xs text-muted-foreground tabular-nums sm:text-sm">
									{currentIndex + 1} of {studyCards.length}
								</span>
							</div>
						</div>
					</div>
				</section>
			</MotionConfig>
		</LazyMotion>
	);
}

/**
 * Opens the next card in the queue after a delete, else the previous one. When
 * the deleted card was the queue's last (say, the only missed card), it opens
 * the card's neighbor in the set, and resuming falls back to the whole set.
 */
function getResumeAfterDeleting(
	cardId: string,
	cards: Flashcard[],
	queue: FlashcardSessionQueue,
	queueIndex: number,
): FlashcardSessionResume {
	const setIndex = cards.findIndex((card) => card.id === cardId);
	const target =
		queue.cardIds[queueIndex + 1] ??
		queue.cardIds[queueIndex - 1] ??
		(cards[setIndex + 1] ?? cards[setIndex - 1])!.id;
	return {
		...queue,
		cardId: target,
		cardIds: queue.cardIds.filter((queuedId) => queuedId !== cardId),
	};
}

function getStudyCards(cardIds: string[], cardsById: ReadonlyMap<string, Flashcard>): Flashcard[] {
	const cards: Flashcard[] = [];
	for (const cardId of cardIds) {
		const card = cardsById.get(cardId);
		if (card) cards.push(card);
	}
	return cards;
}

function describeFlashcardRating(rating: FlashcardStudyRating | undefined): {
	label: string;
	tone: StudyProgressTone;
} {
	switch (rating) {
		case "again":
			return { label: "Missed", tone: "missed" };
		case "hard":
			return { label: "Hard", tone: "hard" };
		case "good":
			return { label: "Got it", tone: "correct" };
		case "easy":
			return { label: "Easy", tone: "correct" };
		default:
			return { label: "Not reviewed", tone: "unseen" };
	}
}

function FlashcardFace({
	active = true,
	action,
	back = false,
	content,
	label,
}: {
	active?: boolean;
	action: ReactNode;
	back?: boolean;
	content: TiptapDocumentJson;
	label: string;
}) {
	const textLength = countFlashcardText(content);
	const densityClass =
		textLength > 500 ? "is-very-dense" : textLength > 220 ? "is-dense" : undefined;

	return (
		<div
			aria-hidden={!active}
			className={cn("workspace-flashcard-face", back && "workspace-flashcard-back")}
			inert={!active}
		>
			<span className="absolute top-5 left-5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
				{label}
			</span>
			{action}
			<StudyRichText
				className="w-full"
				content={content}
				proseClassName={cn("workspace-flashcard-prose", densityClass)}
			/>
		</div>
	);
}

function countFlashcardText(value: unknown): number {
	if (Array.isArray(value)) {
		return value.reduce((length, entry) => length + countFlashcardText(entry), 0);
	}
	if (!isRecord(value)) return 0;
	return (
		(typeof value.text === "string" ? value.text.length : 0) + countFlashcardText(value.content)
	);
}

function FlashcardViewerSkeleton() {
	return (
		<div className="flex h-full min-h-0 flex-col px-4 py-5 sm:px-8 sm:py-7">
			<div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-4">
				<Skeleton className="min-h-72 flex-1 rounded-2xl sm:min-h-96" />
				<div className="space-y-3">
					<Skeleton className="h-2 w-full rounded-full" />
					<div className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
						<Skeleton className="h-4 w-20 justify-self-start" />
						<div className="col-start-2 flex items-center justify-center gap-1 sm:gap-2">
							<Skeleton className="size-11 rounded-xl sm:size-12" />
							<Skeleton className="h-11 w-20 rounded-xl sm:h-12 sm:w-24" />
							<Skeleton className="h-11 w-20 rounded-xl sm:h-12 sm:w-24" />
							<Skeleton className="size-11 rounded-xl sm:size-12" />
						</div>
						<Skeleton className="col-start-3 h-4 w-14 justify-self-end" />
					</div>
				</div>
			</div>
		</div>
	);
}
