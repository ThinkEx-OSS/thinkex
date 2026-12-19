import {
	parseEntryRichTextHtml,
	parseStoredEntryRichText,
} from "#/features/workspaces/content/entry-rich-text";
import type { JsonValue } from "#/features/workspaces/contracts";
import { serializeTiptapDocumentToHtml } from "#/features/workspaces/documents/document-ai-html";
import type { TiptapDocumentJson } from "#/features/workspaces/documents/tiptap-document";
import {
	createWorkspaceEntryId,
	workspaceEntryIdSchema,
} from "#/features/workspaces/locations/workspace-location";
import { sha256Base64UrlText } from "#/lib/binary";
import { isRecord } from "#/lib/record";

export const FLASHCARD_SET_VERSION = 1;
const flashcardIdSchema = workspaceEntryIdSchema;

export interface Flashcard {
	id: string;
	front: TiptapDocumentJson;
	back: TiptapDocumentJson;
}

export interface FlashcardSetContent {
	version: typeof FLASHCARD_SET_VERSION;
	cards: Flashcard[];
}

interface FlashcardHtmlCard {
	id: string;
	front: string;
	back: string;
}

export function createFlashcardSetFromHtml(cards: Array<{ front: string; back: string }>) {
	if (cards.length === 0) throw new Error("A flashcard set needs at least one card.");
	return {
		version: FLASHCARD_SET_VERSION,
		cards: cards.map((card) => ({
			id: createWorkspaceEntryId("c"),
			front: parseFlashcardSideHtml(card.front),
			back: parseFlashcardSideHtml(card.back),
		})),
	} satisfies FlashcardSetContent;
}

export function parseFlashcardSideHtml(html: string) {
	return parseEntryRichTextHtml(html, "Flashcard");
}

/**
 * Builds one card side from text a person typed: blank lines start a new
 * paragraph, single line breaks stay line breaks. Text is never parsed as
 * markup, so `<` and `&` read back exactly as typed.
 */
export function createFlashcardSideFromText(text: string): TiptapDocumentJson {
	// Strip what normalization would drop anyway (NUL) before deciding the side
	// is empty, so it can never be stored as an empty paragraph.
	const paragraphs = text
		.replaceAll("\u0000", "")
		.replaceAll("\r\n", "\n")
		.split(/\n\s*\n/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
	if (paragraphs.length === 0) throw new Error("A flashcard side cannot be empty.");
	return parseStoredEntryRichText(
		{
			type: "doc",
			content: paragraphs.map((paragraph) => ({
				type: "paragraph",
				content: paragraph
					.split("\n")
					.flatMap((line, index): JsonValue[] => [
						...(index === 0 ? [] : [{ type: "hardBreak" }]),
						...(line ? [{ type: "text", text: line }] : []),
					]),
			})),
		},
		"Flashcard",
	);
}

/**
 * Reads a card side back as the text a person would type for it. `plain` says
 * whether that text round-trips through `createFlashcardSideFromText`; when it
 * does not, the side carries formatting that saving the text would drop.
 */
export function readFlashcardSideAsText(side: TiptapDocumentJson): {
	plain: boolean;
	text: string;
} {
	const visit = (node: unknown): string => {
		if (Array.isArray(node)) return node.map(visit).join("");
		if (!isRecord(node)) return "";
		if (node.type === "text") return typeof node.text === "string" ? node.text : "";
		if (node.type === "hardBreak") return "\n";
		if (node.type === "inlineMath" || node.type === "blockMath") {
			const latex = isRecord(node.attrs) ? node.attrs.latex : undefined;
			return typeof latex === "string" ? latex : "";
		}
		const blocks = Array.isArray(node.content) ? node.content : [];
		if (node.type === "doc" || node.type === "bulletList" || node.type === "orderedList") {
			return blocks
				.map((block, index) => {
					const text = visit(block);
					if (node.type === "bulletList") return `- ${text}`;
					if (node.type === "orderedList") return `${index + 1}. ${text}`;
					return text;
				})
				.join(node.type === "doc" ? "\n\n" : "\n");
		}
		if (node.type === "listItem") return blocks.map(visit).join("\n");
		return visit(blocks);
	};
	const text = visit(side).trim();
	// Plain means saving the text unchanged rebuilds this exact side. Checking
	// the round trip catches every lossy case — marks, lists, math, but also
	// runs of line breaks that would come back as paragraph breaks.
	return { plain: rebuildsSide(text, side), text };
}

function rebuildsSide(text: string, side: TiptapDocumentJson) {
	try {
		return (
			JSON.stringify(createFlashcardSideFromText(text)) ===
			JSON.stringify(parseStoredEntryRichText(side, "Flashcard"))
		);
	} catch {
		return false;
	}
}

export function parseFlashcardSetContent(content: string | null): FlashcardSetContent {
	if (!content?.trim()) {
		throw new Error("Flashcard content is missing.");
	}

	const value: unknown = JSON.parse(content);
	if (!isRecord(value) || value.version !== FLASHCARD_SET_VERSION || !Array.isArray(value.cards)) {
		throw new Error("Flashcard content has an unsupported format.");
	}
	if (value.cards.length === 0) {
		throw new Error("A flashcard set needs at least one card.");
	}

	const seenIds = new Set<string>();
	const cards = value.cards.map((card) => {
		if (!isRecord(card)) {
			throw new Error("Flashcard content contains an invalid card ID.");
		}
		const cardId = flashcardIdSchema.safeParse(card.id);
		if (!cardId.success) {
			throw new Error("Flashcard content contains an invalid card ID.");
		}
		if (seenIds.has(cardId.data)) {
			throw new Error("Flashcard content contains a duplicate card ID.");
		}
		seenIds.add(cardId.data);

		const front = parseStoredEntryRichText(card.front, "Flashcard");
		const back = parseStoredEntryRichText(card.back, "Flashcard");
		return { id: cardId.data, front, back };
	});

	return { version: FLASHCARD_SET_VERSION, cards };
}

export function stringifyFlashcardSetContent(content: FlashcardSetContent) {
	return `${JSON.stringify(content)}\n`;
}

export async function createFlashcardRevision(card: Flashcard) {
	return (await sha256Base64UrlText(JSON.stringify({ front: card.front, back: card.back }))).slice(
		0,
		6,
	);
}

export function serializeFlashcardSetToHtml(content: FlashcardSetContent): FlashcardHtmlCard[] {
	return content.cards.map((card) => ({
		id: card.id,
		front: serializeTiptapDocumentToHtml(card.front),
		back: serializeTiptapDocumentToHtml(card.back),
	}));
}
