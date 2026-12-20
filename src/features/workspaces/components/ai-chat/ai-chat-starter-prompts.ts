import type { WorkspaceItem } from "#/features/workspaces/contracts";
import type { WorkspaceAiContextScope } from "#/features/workspaces/model/workspace-ai-context-types";

/**
 * Starter prompts for an empty chat, derived from what the AI can currently
 * see. They teach the explicit-context model — what is selected changes what
 * is offered — and surface capabilities that otherwise hide behind phrasing
 * (e.g. "Teach me…" is the socratic-tutor skill's trigger).
 *
 * A prompt fills the composer rather than sending: staged files, quotes, the
 * allowance gate and the user's own edit all stay on the normal send path. A
 * prompt whose text ends in a space is a template the user is meant to finish.
 */
export type AiChatStarterPrompt = {
	id: string;
	label: string;
	prompt: string;
};

export type AiChatStarterPromptFocus = "empty-workspace" | "items" | "quote" | "workspace";

export type AiChatStarterPrompts = {
	focus: AiChatStarterPromptFocus;
	prompts: AiChatStarterPrompt[];
	/** Shown when nothing is in focus: how to point the AI at something. */
	showContextHint: boolean;
};

type StarterPromptDefinition = AiChatStarterPrompt & {
	/** Creates or edits workspace content, so view-only members don't get it. */
	writes?: boolean;
};

const MAX_PROMPTS = 4;
const MAX_NAME_LENGTH = 40;

export function getAiChatStarterPrompts(
	context: Pick<
		WorkspaceAiContextScope,
		"activeItem" | "itemsById" | "selectedItemIds" | "selectedQuotes"
	>,
	options: { canWrite: boolean },
): AiChatStarterPrompts {
	const result = (
		focus: AiChatStarterPromptFocus,
		definitions: StarterPromptDefinition[],
	): AiChatStarterPrompts => ({
		focus,
		prompts: definitions
			.filter((definition) => options.canWrite || !definition.writes)
			.slice(0, MAX_PROMPTS)
			.map(({ id, label, prompt }) => ({ id, label, prompt })),
		showContextHint: focus === "workspace",
	});

	if (context.selectedQuotes.length > 0) {
		return result("quote", getQuotePrompts(context.selectedQuotes.length));
	}

	const selectedItems = context.selectedItemIds.flatMap((id) => {
		const item = context.itemsById.get(id);
		return item ? [item] : [];
	});

	if (selectedItems.length > 1) {
		return result("items", getMultiItemPrompts(selectedItems.length));
	}

	const focusItem = selectedItems[0] ?? context.activeItem;

	if (focusItem) {
		return result("items", getSingleItemPrompts(focusItem));
	}

	if (context.itemsById.size === 0) {
		return result("empty-workspace", [
			{ id: "teach-topic", label: "Teach me a topic", prompt: "Teach me about " },
			{ id: "research-topic", label: "Research a topic", prompt: "Find good sources on " },
			{
				id: "study-plan",
				label: "Plan my studying",
				prompt: "Help me make a study plan for ",
			},
		]);
	}

	return result("workspace", [
		{
			id: "workspace-overview",
			label: "What's in this workspace?",
			prompt: "Give me an overview of what's in this workspace.",
		},
		{
			id: "workspace-study-guide",
			label: "Make a study guide",
			prompt: "Make a study guide document covering the main topics in this workspace.",
			writes: true,
		},
		{ id: "teach-topic", label: "Teach me a topic", prompt: "Teach me about " },
	]);
}

function getQuotePrompts(count: number): StarterPromptDefinition[] {
	const subject = count > 1 ? "these passages" : "this passage";

	return [
		{ id: "quote-explain", label: "Explain this", prompt: `Explain ${subject}.` },
		{
			id: "quote-simplify",
			label: "Explain it simply",
			prompt: `Explain ${subject} in simpler terms, with an example.`,
		},
		{
			id: "quote-related",
			label: "Find related material",
			prompt: `Find material in my workspace related to ${subject}.`,
		},
	];
}

function getMultiItemPrompts(count: number): StarterPromptDefinition[] {
	return [
		{
			id: "items-compare",
			label: "Compare these",
			prompt: `Compare the ${count} selected items: where do they agree, and where do they differ?`,
		},
		{
			id: "items-synthesize",
			label: "Summarize together",
			prompt: `Summarize the key ideas across the ${count} selected items.`,
		},
		{
			id: "items-flashcards",
			label: "Make flashcards",
			prompt: `Make a flashcard set covering the ${count} selected items.`,
			writes: true,
		},
	];
}

function getSingleItemPrompts(item: WorkspaceItem): StarterPromptDefinition[] {
	const name = `"${truncateName(item.name)}"`;

	switch (item.type) {
		case "folder":
			return [
				{
					id: "folder-overview",
					label: "Summarize this folder",
					prompt: `Summarize what's in the ${name} folder.`,
				},
				{
					id: "folder-study-guide",
					label: "Make a study guide",
					prompt: `Make a study guide document covering the ${name} folder.`,
					writes: true,
				},
			];
		case "flashcard":
		case "quiz":
			return [
				{
					id: "set-teach",
					label: "Teach me this",
					prompt: `Teach me the concepts behind ${name}.`,
				},
				{
					id: "set-hardest",
					label: "Explain the hardest parts",
					prompt: `Which parts of ${name} are hardest? Explain them.`,
				},
				{
					id: "set-extend",
					label: "Add more",
					prompt: `Add more ${item.type === "quiz" ? "questions" : "cards"} to ${name} on what it doesn't cover yet.`,
					writes: true,
				},
			];
		case "recording":
			return [
				{ id: "item-summarize", label: "Summarize", prompt: `Summarize ${name}.` },
				{
					id: "recording-takeaways",
					label: "Key takeaways",
					prompt: `List the key points and any action items from ${name}.`,
				},
				{
					id: "item-flashcards",
					label: "Make flashcards",
					prompt: `Make a flashcard set from ${name}.`,
					writes: true,
				},
			];
		case "document":
		case "file":
			return [
				{ id: "item-summarize", label: "Summarize", prompt: `Summarize ${name}.` },
				{
					id: "item-concepts",
					label: "Key concepts",
					prompt: `What are the key concepts in ${name}?`,
				},
				{ id: "item-teach", label: "Teach me this", prompt: `Teach me ${name}.` },
				{
					id: "item-flashcards",
					label: "Make flashcards",
					prompt: `Make a flashcard set from ${name}.`,
					writes: true,
				},
			];
	}
}

/**
 * Starter prompts step aside once the user is typing or something is about to
 * send: a pick replaces the draft, and a queued message is about to fill the
 * transcript anyway. Whitespace is not a draft.
 */
export function shouldShowAiChatStarterPrompts(input: {
	draftText: string | undefined;
	hasQueuedMessage: boolean;
}) {
	return !input.hasQueuedMessage && !input.draftText?.trim();
}

/**
 * Focus the composer with the caret after its text, so a picked template
 * ("Teach me about ") can be finished by typing. Returns whether a composer
 * was found: a missing one (e.g. a question card in its place) is a no-op.
 */
export function focusAiChatComposerAtEnd(
	container: Pick<Element, "querySelector"> | null | undefined,
) {
	const textarea = container?.querySelector<HTMLTextAreaElement>(
		AI_CHAT_COMPOSER_TEXTAREA_SELECTOR,
	);

	if (!textarea) {
		return false;
	}

	textarea.focus();
	textarea.setSelectionRange(textarea.value.length, textarea.value.length);
	return true;
}

/**
 * Type a picked prompt into the composer the way the user would, so it lands
 * on the textarea's native undo stack: Cmd/Ctrl+Z takes it back out (and the
 * starter prompts reappear), Cmd/Ctrl+Shift+Z puts it back. Setting the draft
 * through state instead would be invisible to undo.
 *
 * Replaces whatever is in the box: prompts only show for an empty or
 * whitespace-only draft. The resulting input event flows through the
 * textarea's onChange into the draft store like a keystroke.
 *
 * `execCommand` is deprecated but remains the only way to edit a text field
 * through the browser's undo history. Returns false when the composer is
 * missing or the browser refused the edit (e.g. read-only during dictation);
 * the caller then falls back to setting the draft directly.
 */
export function typeIntoAiChatComposer(
	container: Pick<Element, "querySelector"> | null | undefined,
	text: string,
) {
	const textarea = container?.querySelector<HTMLTextAreaElement>(
		AI_CHAT_COMPOSER_TEXTAREA_SELECTOR,
	);

	if (!textarea || textarea.readOnly || textarea.disabled) {
		return false;
	}

	textarea.focus();
	textarea.setSelectionRange(0, textarea.value.length);

	try {
		return textarea.ownerDocument.execCommand("insertText", false, text);
	} catch {
		return false;
	}
}

/** Matches the `name` AiChatPromptInput gives its textarea. */
export const AI_CHAT_COMPOSER_TEXTAREA_SELECTOR = 'textarea[name="message"]';

function truncateName(name: string) {
	return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1).trimEnd()}…` : name;
}
