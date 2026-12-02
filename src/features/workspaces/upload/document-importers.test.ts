import { describe, expect, it } from "vitest";

import {
	extractDocumentPreviewText,
	withDocumentPreviewMetadata,
} from "#/features/workspaces/documents/document-preview-text";
import { coerceTiptapDocumentProjection } from "#/features/workspaces/documents/tiptap-document";
import { workspaceDocumentImportFormats } from "#/features/workspaces/upload/document-importers";

function getImporter(id: "plain_text" | "code" | "markdown") {
	const importer = workspaceDocumentImportFormats.find((format) => format.id === id);

	if (!importer) {
		throw new Error(`Missing importer ${id}`);
	}

	return importer;
}

describe("workspace document importers", () => {
	it("drops NUL characters from a text file saved as UTF-16", async () => {
		const file = new File(["h\u0000e\u0000l\u0000l\u0000o\u0000\nworld"], "existing.txt", {
			type: "text/plain",
		});

		const imported = await getImporter("plain_text").importFile(file);

		expect(imported.initialContent).not.toContain("\u0000");
		expect(imported.initialContent).not.toContain("\\u0000");
		expect(extractDocumentPreviewText(imported.initialContent)).toBe("hello\nworld");
	});

	it("keeps NUL characters out of the preview metadata", async () => {
		const file = new File(["here is some text to write\u0000\u0000hello"], "existing.txt", {
			type: "text/plain",
		});

		const imported = await getImporter("plain_text").importFile(file);
		const metadata = withDocumentPreviewMetadata(imported.metadataJson, imported.initialContent);

		expect(metadata.previewText).toBe("here is some text to writehello");
	});

	it("keeps the other paragraphs when a line holds only NUL characters", async () => {
		const file = new File(["first\n\u0000\u0000\u0000\nlast"], "existing.txt", {
			type: "text/plain",
		});

		const imported = await getImporter("plain_text").importFile(file);
		const projection = coerceTiptapDocumentProjection(JSON.parse(imported.initialContent));

		expect(projection.warnings).toEqual([]);
		expect(extractDocumentPreviewText(imported.initialContent)).toContain("first");
		expect(extractDocumentPreviewText(imported.initialContent)).toContain("last");
	});

	it("drops NUL characters from a code file", async () => {
		const file = new File(["const\u0000value = 1;"], "example.ts", { type: "text/plain" });

		const imported = await getImporter("code").importFile(file);

		expect(imported.initialContent).not.toContain("\u0000");
		expect(imported.initialContent).not.toContain("\\u0000");
	});

	it("drops NUL characters from a markdown file", async () => {
		const file = new File(["# Head\u0000ing"], "notes.md", { type: "text/markdown" });

		const imported = await getImporter("markdown").importFile(file);

		expect(imported.initialContent).not.toContain("\u0000");
		expect(imported.initialContent).not.toContain("\\u0000");
		expect(extractDocumentPreviewText(imported.initialContent)).toBe("Heading");
	});
});
