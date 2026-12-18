// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ThemedToken } from "shiki/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { highlightCodeTokens } = vi.hoisted(() => ({ highlightCodeTokens: vi.fn() }));

vi.mock("#/features/workspaces/documents/code-block-shiki/highlighter", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("#/features/workspaces/documents/code-block-shiki/highlighter")
	>()),
	highlightCodeTokens,
}));

import { CodeBlock } from "#/features/workspaces/components/ai-chat/ai-chat-code-block";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Shape Shiki returns for dual themes: bg/fg carry the dark variables inline.
const tokenize = (code: string) => ({
	bg: "#fff;--shiki-dark-bg:#24292e",
	fg: "#24292e;--shiki-dark:#e1e4e8",
	tokens: code.split("\n").map((line) =>
		line
			.split(/(?= )/)
			.map(
				(content): ThemedToken => ({
					content,
					offset: 0,
					htmlStyle: { color: "#D73A49", "--shiki-dark": "#F97583" },
				}),
			),
	),
});

// A thenable whose callbacks run synchronously: highlighting "finishes"
// during render, before the component's effect subscribes. This is the warm
// highlighter race that left production code blocks plain.
const resolvedSynchronously = (value: unknown) => ({
	// oxlint-disable-next-line eslint-plugin-unicorn(no-thenable)
	then(onFulfilled: (result: unknown) => void) {
		onFulfilled(value);
		return Promise.resolve();
	},
});

const firstLineTokenCount = (container: HTMLElement, index = 0) =>
	container.querySelectorAll("pre code")[index]?.querySelector(":scope > span")?.children.length;

describe("CodeBlock highlighting", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		highlightCodeTokens.mockReset();
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
	});

	it("shows highlighted tokens when highlighting finishes before the effect subscribes", async () => {
		const code = "import os\nprint(os.name)";
		highlightCodeTokens.mockImplementation(({ code: c }: { code: string }) =>
			resolvedSynchronously(tokenize(c)),
		);

		await act(async () => root.render(<CodeBlock code={code} language="python" />));

		expect(firstLineTokenCount(container)).toBe(2);
	});

	it("shows highlighted tokens for another block mounted with the same cached code", async () => {
		const code = "import sys\nprint(sys.argv)";
		highlightCodeTokens.mockImplementation(({ code: c }: { code: string }) =>
			Promise.resolve(tokenize(c)),
		);

		await act(async () => root.render(<CodeBlock code={code} language="python" />));
		expect(firstLineTokenCount(container)).toBe(2);

		await act(async () =>
			root.render(
				<>
					<CodeBlock code={code} language="python" />
					<CodeBlock code={code} language="python" />
				</>,
			),
		);

		expect(firstLineTokenCount(container, 1)).toBe(2);
		expect(highlightCodeTokens).toHaveBeenCalledTimes(1);
	});

	it("splits dual-theme background and foreground into separate CSS properties", async () => {
		const code = "import re";
		highlightCodeTokens.mockImplementation(({ code: c }: { code: string }) =>
			Promise.resolve(tokenize(c)),
		);

		await act(async () => root.render(<CodeBlock code={code} language="python" />));

		const pre = container.querySelector("pre");
		expect(pre?.style.backgroundColor).toBe("rgb(255, 255, 255)");
		expect(pre?.style.getPropertyValue("--shiki-dark-bg")).toBe("#24292e");
		expect(pre?.style.color).toBe("rgb(36, 41, 46)");
		expect(pre?.style.getPropertyValue("--shiki-dark")).toBe("#e1e4e8");
	});
});
