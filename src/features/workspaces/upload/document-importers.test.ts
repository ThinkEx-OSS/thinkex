import { describe, expect, it } from "vitest";

import { WorkspaceFileConversionError } from "#/features/workspaces/conversion/errors";
import { workspaceDocumentImportFormats } from "#/features/workspaces/upload/document-importers";

function importer(id: string) {
	const format = workspaceDocumentImportFormats.find((candidate) => candidate.id === id);
	if (!format) throw new Error(`Missing importer ${id}`);
	return format;
}

describe("workspace document importers", () => {
	it("rejects an empty table with a user-facing conversion error", async () => {
		await expect(importer("csv").importFile(new File([""], "empty.csv"))).rejects.toMatchObject({
			name: "WorkspaceFileConversionError",
			userMessage: "This table file is empty.",
		} satisfies Partial<WorkspaceFileConversionError>);
	});
});
