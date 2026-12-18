import { z } from "zod";

import {
	applyOrderedEntryEdits,
	OrderedEntryEditError,
	type OrderedEntryEditTarget,
} from "#/features/workspaces/content/ordered-entry-edits";
import { replaceUniqueText } from "#/features/workspaces/content/replace-unique-text";
import {
	createFlashcardRevision,
	parseFlashcardSideHtml,
	type Flashcard,
	type FlashcardSetContent,
} from "#/features/workspaces/flashcards/flashcard-content";
import { entryRichTextHtmlSchema } from "#/features/workspaces/content/entry-rich-text";
import { serializeTiptapDocumentToHtml } from "#/features/workspaces/documents/document-ai-html";
import {
	createWorkspaceEntryId,
	workspaceUnitRefInputSchema,
} from "#/features/workspaces/locations/workspace-location";

const editTextSchema = z.string().max(8_000);

export const flashcardEditSchema = z.union([
	z.strictObject({
		op: z.enum(["insert_before", "insert_after"]),
		ref: workspaceUnitRefInputSchema,
		front: entryRichTextHtmlSchema,
		back: entryRichTextHtmlSchema,
	}),
	z
		.strictObject({
			op: z.literal("update"),
			ref: workspaceUnitRefInputSchema,
			front: entryRichTextHtmlSchema.optional(),
			back: entryRichTextHtmlSchema.optional(),
		})
		.refine((value) => value.front !== undefined || value.back !== undefined, {
			message: "Provide a new front or back.",
		}),
	z.strictObject({
		op: z.literal("replace"),
		ref: workspaceUnitRefInputSchema,
		front: entryRichTextHtmlSchema,
		back: entryRichTextHtmlSchema,
	}),
	z.strictObject({
		op: z.literal("replace_text"),
		ref: workspaceUnitRefInputSchema,
		side: z.enum(["front", "back"]),
		find: editTextSchema
			.min(1)
			.describe("Exact HTML text from the selected side. It must appear exactly once."),
		replace: editTextSchema.describe("Replacement text. May be empty."),
	}),
	z
		.strictObject({
			op: z.literal("move"),
			ref: workspaceUnitRefInputSchema,
			beforeRef: workspaceUnitRefInputSchema.optional(),
			afterRef: workspaceUnitRefInputSchema.optional(),
		})
		.refine((edit) => Boolean(edit.beforeRef) !== Boolean(edit.afterRef), {
			message: "Provide exactly one of beforeRef or afterRef.",
		}),
	z.strictObject({
		op: z.literal("delete"),
		ref: workspaceUnitRefInputSchema,
	}),
]);

export type FlashcardEdit = z.output<typeof flashcardEditSchema>;

export async function applyFlashcardEdits(
	content: FlashcardSetContent,
	edits: FlashcardEdit[],
	targets: ReadonlyMap<string, OrderedEntryEditTarget>,
) {
	const result = await applyOrderedEntryEdits({
		entries: content.cards,
		edits,
		targets,
		computeRevision: createFlashcardRevision,
		createEntry: createCardFromEdit,
		reviseEntry: reviseCard,
		lastEntryDetail: "A flashcard set needs at least one card.",
	});

	return {
		applied: result.applied,
		failed: result.failed,
		content: { ...content, cards: result.entries },
	};
}

/**
 * Appends a card someone wrote by hand. The caller's card ID doubles as the
 * request's identity: resending the same card (a retry after a lost response)
 * leaves the set as it is instead of adding a second copy.
 */
export function addFlashcard(content: FlashcardSetContent, card: Flashcard): FlashcardSetContent {
	const existing = content.cards.find((entry) => entry.id === card.id);
	if (existing) {
		if (JSON.stringify(existing) === JSON.stringify(card)) return content;
		throw new Error("This card was already added. Close the dialog to see it.");
	}
	return { ...content, cards: [...content.cards, card] };
}

/**
 * Rewrites one or both sides of a card, keeping its ID and study progress.
 * `revision` is the card as the editor saw it; if anyone changed the card
 * since, the edit is refused rather than silently overwriting their work.
 */
export async function updateFlashcard(
	content: FlashcardSetContent,
	edit: { cardId: string; revision: string; sides: Partial<Pick<Flashcard, "back" | "front">> },
): Promise<FlashcardSetContent> {
	const index = await findUnchangedCard(content, edit);
	const cards = [...content.cards];
	cards[index] = { ...cards[index]!, ...edit.sides };
	return { ...content, cards };
}

/**
 * Removes one card, as the editor saw it when confirming (`revision`). A set
 * always keeps at least one card.
 */
export async function deleteFlashcard(
	content: FlashcardSetContent,
	edit: { cardId: string; revision: string },
): Promise<FlashcardSetContent> {
	const index = await findUnchangedCard(content, edit);
	if (content.cards.length === 1) throw new Error("A flashcard set needs at least one card.");
	return { ...content, cards: content.cards.filter((_, cardIndex) => cardIndex !== index) };
}

async function findUnchangedCard(
	content: FlashcardSetContent,
	edit: { cardId: string; revision: string },
) {
	const index = content.cards.findIndex((card) => card.id === edit.cardId);
	if (index < 0) throw new Error("That card is no longer in this set.");
	if ((await createFlashcardRevision(content.cards[index]!)) !== edit.revision) {
		throw new Error("Someone changed this card in the meantime. Take another look and try again.");
	}
	return index;
}

function createCardFromEdit(edit: FlashcardEdit): Flashcard {
	if (edit.op !== "insert_before" && edit.op !== "insert_after") {
		throw new Error("Unsupported flashcard edit.");
	}
	return {
		id: createWorkspaceEntryId("c"),
		front: parseFlashcardSideHtml(edit.front),
		back: parseFlashcardSideHtml(edit.back),
	};
}

function reviseCard(card: Flashcard, edit: FlashcardEdit): Flashcard {
	if (edit.op === "update") {
		return {
			...card,
			...(edit.front === undefined ? {} : { front: parseFlashcardSideHtml(edit.front) }),
			...(edit.back === undefined ? {} : { back: parseFlashcardSideHtml(edit.back) }),
		};
	}
	if (edit.op === "replace") {
		return {
			id: card.id,
			front: parseFlashcardSideHtml(edit.front),
			back: parseFlashcardSideHtml(edit.back),
		};
	}
	if (edit.op === "replace_text") {
		const replaced = replaceUniqueText(
			serializeTiptapDocumentToHtml(card[edit.side]),
			edit.find,
			edit.replace,
		);
		if (!replaced.ok) {
			throw new OrderedEntryEditError(replaced.code, replaced.detail);
		}
		return {
			...card,
			[edit.side]: parseFlashcardSideHtml(replaced.text),
		};
	}
	throw new Error("Unsupported flashcard edit.");
}
