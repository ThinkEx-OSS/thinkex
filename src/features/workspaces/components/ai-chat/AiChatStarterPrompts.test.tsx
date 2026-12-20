import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import AiChatStarterPrompts from "#/features/workspaces/components/ai-chat/AiChatStarterPrompts";
import { WorkspaceMutationAccessProvider } from "#/features/workspaces/components/workspace-mutation-access";
import type { WorkspaceItem, WorkspaceMembershipRole } from "#/features/workspaces/contracts";
import type { WorkspaceAiContextScope } from "#/features/workspaces/model/workspace-ai-context-types";

const pdf: WorkspaceItem = {
	color: null,
	createdAt: "2026-01-01T00:00:00.000Z",
	id: "file-1",
	metadataJson: {},
	name: "Lecture 3.pdf",
	parentId: null,
	refKey: "reffile1",
	sortOrder: 0,
	type: "file",
	updatedAt: "2026-01-01T00:00:00.000Z",
	workspaceId: "workspace-1",
};

function scope(overrides: Partial<WorkspaceAiContextScope> = {}): WorkspaceAiContextScope {
	return {
		itemViewStatesByViewInstanceId: {},
		itemsById: new Map([[pdf.id, pdf]]),
		presentation: { mode: "standard" } as WorkspaceAiContextScope["presentation"],
		selectedItemIds: [],
		selectedQuotes: [],
		tabs: [],
		workspaceId: "workspace-1",
		workspaceName: "Biology",
		...overrides,
	};
}

function render(context: WorkspaceAiContextScope, role: WorkspaceMembershipRole = "editor") {
	return renderToStaticMarkup(
		<WorkspaceMutationAccessProvider membershipRole={role}>
			<AiChatStarterPrompts context={context} onPick={vi.fn()} />
		</WorkspaceMutationAccessProvider>,
	);
}

describe("AiChatStarterPrompts", () => {
	it("renders one button per prompt for the item in focus", () => {
		const html = render(scope({ selectedItemIds: [pdf.id] }));

		expect(html.match(/<button/g)).toHaveLength(4);
		expect(html).toContain("Summarize");
		expect(html).toContain("Make flashcards");
	});

	it("hides prompts that write from viewers", () => {
		const html = render(scope({ selectedItemIds: [pdf.id] }), "viewer");

		expect(html.match(/<button/g)).toHaveLength(3);
		expect(html).not.toContain("Make flashcards");
	});

	it("shows the selection hint only when nothing is in focus", () => {
		const hint = "Select items or highlight text";

		expect(render(scope())).toContain(hint);
		expect(render(scope({ selectedItemIds: [pdf.id] }))).not.toContain(hint);
		expect(render(scope({ itemsById: new Map() }))).not.toContain(hint);
	});

	it("uses explicit button type so a pick can never submit a surrounding form", () => {
		const html = render(scope({ selectedItemIds: [pdf.id] }));

		for (const button of html.match(/<button[^>]*>/g) ?? []) {
			expect(button).toContain('type="button"');
		}
	});
});
