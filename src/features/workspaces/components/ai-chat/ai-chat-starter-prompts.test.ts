import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
	AI_CHAT_COMPOSER_TEXTAREA_SELECTOR,
	focusAiChatComposerAtEnd,
	type AiChatComposerTypeResult,
	getAiChatStarterPrompts,
	pickAiChatStarterPrompt,
	shouldShowAiChatStarterPrompts,
	typeIntoAiChatComposer,
} from "#/features/workspaces/components/ai-chat/ai-chat-starter-prompts";
import type { WorkspaceItem } from "#/features/workspaces/contracts";
import type { WorkspaceSelectedQuote } from "#/features/workspaces/model/workspace-selected-quotes";
import { WORKSPACE_ITEM_TYPES } from "#/features/workspaces/workspace-item-registry";

function item(id: string, type: WorkspaceItem["type"], name = id): WorkspaceItem {
	return {
		id,
		workspaceId: "ws",
		parentId: null,
		type,
		name,
		refKey: `ref-${id}`,
		color: null,
		metadataJson: {},
		sortOrder: 0,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

function context({
	activeItem,
	items = [],
	selectedItemIds = [],
	selectedQuotes = [],
}: {
	activeItem?: WorkspaceItem;
	items?: WorkspaceItem[];
	selectedItemIds?: string[];
	selectedQuotes?: WorkspaceSelectedQuote[];
}) {
	return {
		activeItem,
		itemsById: new Map(items.map((entry) => [entry.id, entry])),
		selectedItemIds,
		selectedQuotes,
	};
}

const quote = {
	id: "q1",
	label: "Quote",
	source: { kind: "assistant-response" },
} as WorkspaceSelectedQuote;

const ids = (result: ReturnType<typeof getAiChatStarterPrompts>) =>
	result.prompts.map((prompt) => prompt.id);

function selectOne(type: WorkspaceItem["type"], name = "Thing", canWrite = true) {
	const entry = item("a", type, name);
	return getAiChatStarterPrompts(context({ items: [entry], selectedItemIds: ["a"] }), {
		canWrite,
	});
}

describe("getAiChatStarterPrompts", () => {
	describe("empty workspace", () => {
		it("offers templates the user finishes, with the caret after a trailing space", () => {
			const result = getAiChatStarterPrompts(context({}), { canWrite: true });

			expect(result.focus).toBe("empty-workspace");
			expect(result.showContextHint).toBe(false);
			expect(result.prompts.length).toBeGreaterThan(0);
			for (const prompt of result.prompts) {
				expect(prompt.prompt).toMatch(/\S $/);
			}
		});

		it("offers the same prompts to view-only members, since none of them write", () => {
			expect(getAiChatStarterPrompts(context({}), { canWrite: false })).toEqual(
				getAiChatStarterPrompts(context({}), { canWrite: true }),
			);
		});
	});

	describe("workspace with nothing in focus", () => {
		const workspace = context({ items: [item("a", "document")] });

		it("shows the context hint and a workspace overview", () => {
			const result = getAiChatStarterPrompts(workspace, { canWrite: true });

			expect(result.focus).toBe("workspace");
			expect(result.showContextHint).toBe(true);
			expect(ids(result)).toContain("workspace-overview");
			expect(ids(result)).toContain("workspace-study-guide");
		});

		it("drops the study guide for view-only members", () => {
			const result = getAiChatStarterPrompts(workspace, { canWrite: false });

			expect(ids(result)).not.toContain("workspace-study-guide");
			expect(result.showContextHint).toBe(true);
		});
	});

	describe("highlighted passages", () => {
		it("uses the singular for one passage", () => {
			const result = getAiChatStarterPrompts(context({ selectedQuotes: [quote] }), {
				canWrite: true,
			});

			expect(result.focus).toBe("quote");
			expect(result.prompts[0]?.prompt).toBe("Explain this passage.");
		});

		it("uses the plural for several passages", () => {
			const result = getAiChatStarterPrompts(context({ selectedQuotes: [quote, quote] }), {
				canWrite: true,
			});

			expect(result.prompts[0]?.prompt).toBe("Explain these passages.");
		});

		it("take precedence over selected items and the active item", () => {
			const doc = item("a", "document");
			const result = getAiChatStarterPrompts(
				context({
					activeItem: doc,
					items: [doc, item("b", "file")],
					selectedItemIds: ["a", "b"],
					selectedQuotes: [quote],
				}),
				{ canWrite: true },
			);

			expect(result.focus).toBe("quote");
			expect(result.showContextHint).toBe(false);
		});

		it("still win in an otherwise empty workspace (e.g. a quote from a chat reply)", () => {
			const result = getAiChatStarterPrompts(context({ selectedQuotes: [quote] }), {
				canWrite: false,
			});

			expect(result.focus).toBe("quote");
		});
	});

	describe("a single item in focus", () => {
		it("names a selected file in its prompts", () => {
			const result = selectOne("file", "Lecture 3.pdf");

			expect(result.focus).toBe("items");
			expect(result.showContextHint).toBe(false);
			expect(result.prompts[0]?.prompt).toBe('Summarize "Lecture 3.pdf".');
			expect(ids(result)).toEqual([
				"item-summarize",
				"item-concepts",
				"item-teach",
				"item-flashcards",
			]);
		});

		it("phrases teaching prompts so they reach the socratic-tutor skill", () => {
			for (const type of ["document", "file", "flashcard", "quiz"] as const) {
				const teach = selectOne(type).prompts.find((prompt) => prompt.label === "Teach me this");
				expect(teach?.prompt).toMatch(/^Teach me /);
			}
		});

		it("falls back to the active item when nothing is selected", () => {
			const doc = item("a", "document", "Notes");
			const result = getAiChatStarterPrompts(context({ activeItem: doc, items: [doc] }), {
				canWrite: true,
			});

			expect(result.focus).toBe("items");
			expect(result.prompts[0]?.prompt).toBe('Summarize "Notes".');
		});

		it("prefers the selection over the active item", () => {
			const active = item("a", "document", "Active");
			const selected = item("b", "folder", "Unit 2");
			const result = getAiChatStarterPrompts(
				context({ activeItem: active, items: [active, selected], selectedItemIds: ["b"] }),
				{ canWrite: true },
			);

			expect(result.prompts[0]?.prompt).toBe('Summarize what\'s in the "Unit 2" folder.');
		});

		it("says cards for a flashcard set and questions for a quiz", () => {
			const cards = selectOne("flashcard").prompts.find((prompt) => prompt.id === "set-extend");
			const questions = selectOne("quiz").prompts.find((prompt) => prompt.id === "set-extend");

			expect(cards?.prompt).toContain("more cards");
			expect(questions?.prompt).toContain("more questions");
		});

		it("offers takeaways for a recording", () => {
			expect(ids(selectOne("recording"))).toContain("recording-takeaways");
		});

		it("keeps quotes and other characters in names as typed", () => {
			expect(selectOne("document", 'The "Big" Idea').prompts[0]?.prompt).toBe(
				'Summarize "The "Big" Idea".',
			);
		});
	});

	describe("item names", () => {
		it("keeps a name at the 40-character limit whole", () => {
			const name = "x".repeat(40);
			expect(selectOne("document", name).prompts[0]?.prompt).toBe(`Summarize "${name}".`);
		});

		it("truncates a longer name to 40 characters with an ellipsis", () => {
			const prompt = selectOne("document", "x".repeat(41)).prompts[0]?.prompt;
			expect(prompt).toBe(`Summarize "${"x".repeat(39)}…".`);
		});

		it("does not split an emoji at the cut", () => {
			// U+1F4DA is a surrogate pair; a UTF-16 slice at 39 would keep only
			// its high half and render as a replacement character.
			const name = `${"a".repeat(38)}📚📚b`; // 41 characters
			const prompt = selectOne("document", name).prompts[0]?.prompt;

			expect(prompt).toBe(`Summarize "${"a".repeat(38)}📚…".`);
			expect(prompt).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
		});

		it("keeps a joined emoji whole at the cut", () => {
			const family = "👩‍👩‍👧"; // three people joined by zero-width joiners
			const name = `${"a".repeat(38)}${family}bc`; // 41 characters

			expect(selectOne("document", name).prompts[0]?.prompt).toBe(
				`Summarize "${"a".repeat(38)}${family}…".`,
			);
		});

		it("keeps a letter with combining marks whole at the cut", () => {
			const accented = "e\u0301"; // é as e + combining acute
			const name = `${"a".repeat(38)}${accented}bc`; // 41 characters

			expect(selectOne("document", name).prompts[0]?.prompt).toBe(
				`Summarize "${"a".repeat(38)}${accented}…".`,
			);
		});

		it("counts characters as people see them, not UTF-16 units", () => {
			// 40 emoji are 80 UTF-16 units but 40 characters: within the limit.
			const name = "📚".repeat(40);
			expect(selectOne("document", name).prompts[0]?.prompt).toBe(`Summarize "${name}".`);
		});

		it("does not leave a space before the ellipsis", () => {
			const prompt = selectOne("document", `${"a".repeat(38)} bcd`).prompts[0]?.prompt;
			expect(prompt).toBe(`Summarize "${"a".repeat(38)}…".`);
		});
	});

	describe("several items in focus", () => {
		const items = [item("a", "file"), item("b", "document")];

		it("offers comparison and counts the items", () => {
			const result = getAiChatStarterPrompts(context({ items, selectedItemIds: ["a", "b"] }), {
				canWrite: true,
			});

			expect(result.focus).toBe("items");
			expect(ids(result)).toEqual(["items-compare", "items-synthesize", "items-flashcards"]);
			expect(result.prompts[0]?.prompt).toContain("2 selected items");
		});

		it("drops flashcards for view-only members", () => {
			const result = getAiChatStarterPrompts(context({ items, selectedItemIds: ["a", "b"] }), {
				canWrite: false,
			});

			expect(ids(result)).toEqual(["items-compare", "items-synthesize"]);
		});
	});

	describe("selection that no longer resolves", () => {
		it("counts only items that still exist", () => {
			const doc = item("a", "document", "Kept");
			const result = getAiChatStarterPrompts(
				context({ items: [doc], selectedItemIds: ["a", "deleted"] }),
				{ canWrite: true },
			);

			expect(result.prompts[0]?.prompt).toBe('Summarize "Kept".');
		});

		it("falls back to the active item when every selected id is gone", () => {
			const doc = item("a", "document", "Open");
			const result = getAiChatStarterPrompts(
				context({ activeItem: doc, items: [doc], selectedItemIds: ["gone"] }),
				{ canWrite: true },
			);

			expect(result.prompts[0]?.prompt).toBe('Summarize "Open".');
		});

		it("falls back to the workspace prompts when nothing resolves and nothing is open", () => {
			const result = getAiChatStarterPrompts(
				context({ items: [item("a", "document")], selectedItemIds: ["gone"] }),
				{ canWrite: true },
			);

			expect(result.focus).toBe("workspace");
		});
	});

	describe("every item type", () => {
		for (const type of WORKSPACE_ITEM_TYPES) {
			for (const canWrite of [true, false]) {
				it(`gives ${type} 1-4 unique prompts (canWrite: ${canWrite})`, () => {
					const result = selectOne(type, "Thing", canWrite);
					const promptIds = ids(result);

					expect(promptIds.length).toBeGreaterThan(0);
					expect(promptIds.length).toBeLessThanOrEqual(4);
					expect(new Set(promptIds).size).toBe(promptIds.length);
					for (const prompt of result.prompts) {
						expect(prompt.label.trim()).not.toBe("");
						expect(prompt.prompt.trim()).not.toBe("");
					}
				});
			}
		}

		it("only ever returns id, label and prompt", () => {
			for (const type of WORKSPACE_ITEM_TYPES) {
				for (const prompt of selectOne(type).prompts) {
					expect(Object.keys(prompt).sort()).toEqual(["id", "label", "prompt"]);
				}
			}
		});
	});
});

describe("shouldShowAiChatStarterPrompts", () => {
	it("shows with no draft", () => {
		expect(shouldShowAiChatStarterPrompts({ draftText: undefined, hasQueuedMessage: false })).toBe(
			true,
		);
		expect(shouldShowAiChatStarterPrompts({ draftText: "", hasQueuedMessage: false })).toBe(true);
	});

	it("treats a whitespace-only draft as empty", () => {
		expect(shouldShowAiChatStarterPrompts({ draftText: "  \n\t", hasQueuedMessage: false })).toBe(
			true,
		);
	});

	it("hides once the user has typed, so a pick cannot replace their draft", () => {
		expect(shouldShowAiChatStarterPrompts({ draftText: "h", hasQueuedMessage: false })).toBe(false);
	});

	it("hides while a message is queued to send", () => {
		expect(shouldShowAiChatStarterPrompts({ draftText: "", hasQueuedMessage: true })).toBe(false);
	});
});

describe("focusAiChatComposerAtEnd", () => {
	function fakeTextarea(value: string) {
		return { focus: vi.fn(), setSelectionRange: vi.fn(), value };
	}

	it("focuses the composer and puts the caret after its text", () => {
		const textarea = fakeTextarea("Teach me about ");
		const querySelector = vi.fn(() => textarea);
		const container = { querySelector } as unknown as Pick<Element, "querySelector">;

		expect(focusAiChatComposerAtEnd(container)).toBe(true);
		expect(querySelector).toHaveBeenCalledWith(AI_CHAT_COMPOSER_TEXTAREA_SELECTOR);
		expect(textarea.focus).toHaveBeenCalledOnce();
		expect(textarea.setSelectionRange).toHaveBeenCalledWith(15, 15);
	});

	it("does nothing when the composer is not rendered (e.g. a question card)", () => {
		const container = { querySelector: vi.fn(() => null) } as unknown as Pick<
			Element,
			"querySelector"
		>;
		expect(focusAiChatComposerAtEnd(container)).toBe(false);
	});

	it("does nothing without a container (unmounted before the frame ran)", () => {
		expect(focusAiChatComposerAtEnd(null)).toBe(false);
		expect(focusAiChatComposerAtEnd(undefined)).toBe(false);
	});

	it("targets the name the prompt input actually gives its textarea", () => {
		// The selector and the textarea live in different files; a rename on one
		// side would silently stop focusing, so pin them together.
		const source = readFileSync(new URL("./AiChatPromptInput.tsx", import.meta.url), "utf8");
		expect(AI_CHAT_COMPOSER_TEXTAREA_SELECTOR).toBe('textarea[name="message"]');
		expect(source).toMatch(/<PromptInputTextarea[\s\S]*?name="message"/);
	});
});

describe("typeIntoAiChatComposer", () => {
	type FakeTextarea = ReturnType<typeof fakeComposer>["textarea"];

	function fakeComposer({
		disabled = false,
		execCommand = vi.fn((_command: string, _ui: boolean, _value: string) => true),
		readOnly = false,
		value = "",
	}: {
		disabled?: boolean;
		execCommand?: (command: string, ui: boolean, value: string) => boolean;
		readOnly?: boolean;
		value?: string;
	} = {}) {
		const textarea = {
			disabled,
			focus: vi.fn(),
			ownerDocument: { execCommand },
			readOnly,
			setSelectionRange: vi.fn(),
			value,
		};
		const querySelector = vi.fn((): typeof textarea | null => textarea);
		return {
			container: { querySelector } as unknown as Pick<Element, "querySelector">,
			execCommand,
			querySelector,
			textarea,
		};
	}

	function focusOrder(textarea: FakeTextarea, execCommand: ReturnType<typeof vi.fn>) {
		return [
			textarea.focus.mock.invocationCallOrder[0],
			textarea.setSelectionRange.mock.invocationCallOrder[0],
			execCommand.mock.invocationCallOrder[0],
		];
	}

	it("inserts through the browser's editing command so the pick is undoable", () => {
		const { container, execCommand, querySelector, textarea } = fakeComposer();

		expect(typeIntoAiChatComposer(container, 'Summarize "Notes".')).toBe("typed");
		expect(querySelector).toHaveBeenCalledWith(AI_CHAT_COMPOSER_TEXTAREA_SELECTOR);
		expect(execCommand).toHaveBeenCalledExactlyOnceWith("insertText", false, 'Summarize "Notes".');
		expect(textarea.focus).toHaveBeenCalledOnce();
	});

	it("focuses and selects the whole box before inserting, replacing a whitespace draft", () => {
		const execCommand = vi.fn(() => true);
		const { container, textarea } = fakeComposer({ execCommand, value: "  \n" });

		typeIntoAiChatComposer(container, "Teach me about ");

		expect(textarea.setSelectionRange).toHaveBeenCalledWith(0, 3);
		const [focused, selected, inserted] = focusOrder(textarea, execCommand);
		expect(focused).toBeLessThan(selected!);
		expect(selected).toBeLessThan(inserted!);
	});

	it("keeps a template's trailing space so the user can keep typing", () => {
		const { container, execCommand } = fakeComposer();

		typeIntoAiChatComposer(container, "Teach me about ");

		expect(execCommand).toHaveBeenCalledWith("insertText", false, "Teach me about ");
	});

	it("reports unavailable when the browser refuses the command, so the caller falls back", () => {
		const { container } = fakeComposer({ execCommand: vi.fn(() => false) });
		expect(typeIntoAiChatComposer(container, "x")).toBe("unavailable");
	});

	it("reports unavailable when the command throws", () => {
		const { container } = fakeComposer({
			execCommand: vi.fn(() => {
				throw new Error("unsupported");
			}),
		});
		expect(typeIntoAiChatComposer(container, "x")).toBe("unavailable");
	});

	it("reports a read-only composer (dictation running) as blocked and leaves it alone", () => {
		const { container, execCommand, textarea } = fakeComposer({ readOnly: true });

		expect(typeIntoAiChatComposer(container, "x")).toBe("blocked");
		expect(execCommand).not.toHaveBeenCalled();
		expect(textarea.focus).not.toHaveBeenCalled();
	});

	it("reports a disabled composer as blocked and leaves it alone", () => {
		const { container, execCommand } = fakeComposer({ disabled: true });

		expect(typeIntoAiChatComposer(container, "x")).toBe("blocked");
		expect(execCommand).not.toHaveBeenCalled();
	});

	it("reports unavailable when the composer is not rendered or the panel unmounted", () => {
		const { container, querySelector } = fakeComposer();
		querySelector.mockReturnValue(null);

		expect(typeIntoAiChatComposer(container, "x")).toBe("unavailable");
		expect(typeIntoAiChatComposer(null, "x")).toBe("unavailable");
		expect(typeIntoAiChatComposer(undefined, "x")).toBe("unavailable");
	});
});

describe("pickAiChatStarterPrompt", () => {
	const prompt = { id: "teach-topic", label: "Teach me a topic", prompt: "Teach me about " };

	function effects(typeResult: AiChatComposerTypeResult) {
		return {
			focusComposerAtEnd: vi.fn(),
			recordPick: vi.fn(),
			setDraft: vi.fn(),
			typeIntoComposer: vi.fn((_text: string) => typeResult),
		};
	}

	it("types the prompt natively and records the pick, leaving state alone", () => {
		const fx = effects("typed");

		expect(pickAiChatStarterPrompt(prompt, fx)).toBe("typed");
		expect(fx.typeIntoComposer).toHaveBeenCalledExactlyOnceWith("Teach me about ");
		expect(fx.recordPick).toHaveBeenCalledExactlyOnceWith("teach-topic");
		// A state write after a native insert would leave the undo stack out of
		// step with the box.
		expect(fx.setDraft).not.toHaveBeenCalled();
		expect(fx.focusComposerAtEnd).not.toHaveBeenCalled();
	});

	it("falls back to the draft store and focuses when the browser refuses the insert", () => {
		const fx = effects("unavailable");

		expect(pickAiChatStarterPrompt(prompt, fx)).toBe("unavailable");
		expect(fx.setDraft).toHaveBeenCalledExactlyOnceWith("Teach me about ");
		expect(fx.focusComposerAtEnd).toHaveBeenCalledOnce();
		expect(fx.recordPick).toHaveBeenCalledExactlyOnceWith("teach-topic");
	});

	it("tries the native insert before falling back", () => {
		const fx = effects("unavailable");

		pickAiChatStarterPrompt(prompt, fx);

		expect(fx.typeIntoComposer.mock.invocationCallOrder[0]).toBeLessThan(
			fx.setDraft.mock.invocationCallOrder[0]!,
		);
	});

	it("does nothing while dictation owns the draft, so the pick cannot be overwritten", () => {
		const fx = effects("blocked");

		expect(pickAiChatStarterPrompt(prompt, fx)).toBe("blocked");
		expect(fx.setDraft).not.toHaveBeenCalled();
		expect(fx.focusComposerAtEnd).not.toHaveBeenCalled();
		// Nothing landed, so nothing is counted as picked.
		expect(fx.recordPick).not.toHaveBeenCalled();
	});
});
