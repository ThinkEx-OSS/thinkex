import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import AiChatEmptyState, {
	isAiChatEmptyStateVisible,
} from "#/features/workspaces/components/ai-chat/AiChatEmptyState";

describe("isAiChatEmptyStateVisible", () => {
	it("shows for a chat with no rows", () => {
		expect(isAiChatEmptyStateVisible({ hasAssistantError: false, rowCount: 0 })).toBe(true);
	});

	it("hides once the chat has a row", () => {
		expect(isAiChatEmptyStateVisible({ hasAssistantError: false, rowCount: 1 })).toBe(false);
	});

	it("hides when a failed first send is showing its error", () => {
		expect(isAiChatEmptyStateVisible({ hasAssistantError: true, rowCount: 0 })).toBe(false);
	});
});

describe("AiChatEmptyState", () => {
	it("makes its content clickable inside the click-through overlay", () => {
		const html = renderToStaticMarkup(
			<AiChatEmptyState>
				<span data-testid="slot">prompts</span>
			</AiChatEmptyState>,
		);

		expect(html).toMatch(/<div class="pointer-events-none absolute inset-0/);
		expect(html).toMatch(/class="pointer-events-auto[^"]*"><span data-testid="slot">/);
		expect(html).toContain("Start a new chat");
	});

	it("renders no clickable wrapper without content", () => {
		const html = renderToStaticMarkup(<AiChatEmptyState />);

		expect(html).toContain("Start a new chat");
		expect(html).not.toContain("pointer-events-auto");
	});

	it("treats a hidden slot (undefined) the same as no content", () => {
		expect(renderToStaticMarkup(<AiChatEmptyState>{undefined}</AiChatEmptyState>)).toBe(
			renderToStaticMarkup(<AiChatEmptyState />),
		);
	});
});
