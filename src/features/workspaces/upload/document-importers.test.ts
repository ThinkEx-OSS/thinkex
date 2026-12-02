import { describe, expect, it } from "vitest";

import { WorkspaceFileConversionError } from "#/features/workspaces/conversion/errors";
import { extractDocumentPreviewText } from "#/features/workspaces/documents/document-preview-text";
import { coerceTiptapDocumentProjection } from "#/features/workspaces/documents/tiptap-document";
import { workspaceDocumentImportFormats } from "#/features/workspaces/upload/document-importers";

function getImporter(id: "plain_text" | "csv") {
	const importer = workspaceDocumentImportFormats.find((format) => format.id === id);
	if (!importer) throw new Error(`Missing importer ${id}`);
	return importer;
}

function utf16LeWithBom(text: string) {
	const bytes = new Uint8Array(2 + text.length * 2);
	const view = new DataView(bytes.buffer);
	bytes.set([0xff, 0xfe]);
	for (let index = 0; index < text.length; index++) {
		view.setUint16(2 + index * 2, text.charCodeAt(index), true);
	}
	return bytes;
}

describe("workspace document importers", () => {
	it("decodes a UTF-16 text file instead of reading it as UTF-8", async () => {
		const file = new File([utf16LeWithBom("héllo\n世界")], "notes.txt", { type: "text/plain" });

		const imported = await getImporter("plain_text").importFile(file);

		expect(extractDocumentPreviewText(imported.initialContent)).toBe("héllo\n世界");
	});

	it("strips NUL characters without dropping the surrounding paragraphs", async () => {
		const file = new File(["fir\u0000st\n\u0000\u0000\nlast"], "notes.txt", { type: "text/plain" });

		const imported = await getImporter("plain_text").importFile(file);
		const projection = coerceTiptapDocumentProjection(JSON.parse(imported.initialContent));

		expect(imported.initialContent).not.toContain("\\u0000");
		expect(projection.warnings).toEqual([]);
		expect(extractDocumentPreviewText(imported.initialContent)).toContain("first");
		expect(extractDocumentPreviewText(imported.initialContent)).toContain("last");
	});

	it("rejects an empty table with a user-facing conversion error", async () => {
		await expect(getImporter("csv").importFile(new File([""], "empty.csv"))).rejects.toMatchObject({
			name: "WorkspaceFileConversionError",
			userMessage: "This table file is empty.",
		} satisfies Partial<WorkspaceFileConversionError>);
	});
});
