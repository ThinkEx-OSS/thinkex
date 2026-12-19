import { describe, expect, it } from "vitest";

import {
	createFlashcardSideFromText,
	createFlashcardSetFromHtml,
	parseFlashcardSetContent,
	readFlashcardSideAsText,
	serializeFlashcardSetToHtml,
	stringifyFlashcardSetContent,
} from "#/features/workspaces/flashcards/flashcard-content";

describe("flashcard content", () => {
	it("stores stable IDs and Tiptap JSON while exposing HTML", () => {
		const set = createFlashcardSetFromHtml([
			{ front: "<p>What is <strong>ATP</strong>?</p>", back: "<p>Cellular energy.</p>" },
		]);
		const parsed = parseFlashcardSetContent(stringifyFlashcardSetContent(set));

		expect(parsed.cards[0]?.id).toBe(set.cards[0]?.id);
		expect(parsed.cards[0]?.front.type).toBe("doc");
		expect(serializeFlashcardSetToHtml(parsed)[0]).toMatchObject({
			front: "<p>What is <strong>ATP</strong>?</p>",
			back: "<p>Cellular energy.</p>",
		});
	});

	it("rejects document-only nodes", () => {
		expect(() =>
			createFlashcardSetFromHtml([{ front: "<h2>Heading</h2>", back: "<p>A</p>" }]),
		).toThrow("Flashcard content cannot contain heading nodes.");
	});

	it("rejects empty sets and malformed stored rich text", () => {
		expect(() => parseFlashcardSetContent('{"version":1,"cards":[]}')).toThrow(
			"A flashcard set needs at least one card.",
		);

		const set = createFlashcardSetFromHtml([{ front: "<p>A</p>", back: "<p>1</p>" }]);
		set.cards[0]!.front = { type: "doc", content: [{ type: "unknown" }] };
		expect(() => parseFlashcardSetContent(stringifyFlashcardSetContent(set))).toThrow(
			"Flashcard content contains invalid rich text.",
		);
	});

	it("builds a card side from typed text without reading it as markup", () => {
		const side = createFlashcardSideFromText("a < b & c\r\nnext line\n\n  second  ");

		expect(side).toMatchObject({
			type: "doc",
			content: [
				{
					type: "paragraph",
					content: [
						{ type: "text", text: "a < b & c" },
						{ type: "hardBreak" },
						{ type: "text", text: "next line" },
					],
				},
				{ type: "paragraph", content: [{ type: "text", text: "second" }] },
			],
		});
		expect(
			parseFlashcardSetContent(
				stringifyFlashcardSetContent({
					version: 1,
					cards: [{ id: "c_abcdefgh", front: side, back: side }],
				}),
			).cards[0]?.front,
		).toEqual(side);
		expect(() => createFlashcardSideFromText(" \n\n ")).toThrow();
		expect(() => createFlashcardSideFromText("\u0000 \n\u0000")).toThrow(/cannot be empty/);
	});

	it("reads a side back as editable text and flags formatting", () => {
		const typed = "Line one\nline two\n\nSecond paragraph";
		expect(readFlashcardSideAsText(createFlashcardSideFromText(typed))).toEqual({
			plain: true,
			text: typed,
		});

		const [card] = createFlashcardSetFromHtml([
			{
				front: "<p>What is <strong>ATP</strong>?</p>",
				back: "<ul><li><p>Energy</p></li><li><p>Currency</p></li></ul>",
			},
		]).cards;
		expect(readFlashcardSideAsText(card!.front)).toEqual({ plain: false, text: "What is ATP?" });
		const doubleBreak = createFlashcardSetFromHtml([
			{ front: "<p>one<br><br>two</p>", back: "<p>x</p>" },
		]).cards[0]!.front;
		expect(readFlashcardSideAsText(doubleBreak)).toEqual({ plain: false, text: "one\n\ntwo" });
		expect(readFlashcardSideAsText(card!.back)).toEqual({
			plain: false,
			text: "- Energy\n- Currency",
		});
	});
});
