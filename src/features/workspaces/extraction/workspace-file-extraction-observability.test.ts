import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { recordWorkspaceFileExtractionOutcome } from "#/features/workspaces/extraction/workspace-file-extraction-observability";

const mocks = vi.hoisted(() => ({
	captureEvent: vi.fn(),
	captureException: vi.fn(),
}));

vi.mock("#/integrations/posthog/server", () => ({
	capturePostHogServerEvent: mocks.captureEvent,
	capturePostHogServerException: mocks.captureException,
}));

vi.mock("#/integrations/posthog/server-context", () => ({
	getTelemetryRequestContext: () => ({ properties: {} }),
	getTelemetryRuntimeContext: () => ({ properties: {} }),
}));

const extractionError = new Error(
	"Firecrawl PDF extraction failed (402, request req_1): Insufficient credits",
);

const params = {
	actorUserId: "usr_1",
	assetKind: "pdf" as const,
	itemId: "item_1",
	requestId: null,
	workspaceId: "ws_1",
};

const scheduled: Array<Promise<void>> = [];
const schedule = (task: Promise<void>) => {
	scheduled.push(task);
};

function recordPartialRun() {
	recordWorkspaceFileExtractionOutcome({
		durationMs: 1_200,
		enhancement: { creditsUsed: null, durationMs: 900, error: extractionError, outcome: "error" },
		instanceId: "wf_1",
		liteParse: {
			durationMs: 300,
			markdownLength: 4_096,
			outcome: "success",
			pageCount: 3,
		},
		params,
		schedule,
	});
}

beforeEach(() => {
	mocks.captureEvent.mockReset();
	mocks.captureException.mockReset();
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("recordWorkspaceFileExtractionOutcome", () => {
	it("carries the enhancement error message on a partial run", () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		const error = vi.spyOn(console, "error").mockImplementation(() => {});

		recordPartialRun();

		const properties = mocks.captureEvent.mock.calls[0]?.[0].properties;
		expect(properties.outcome).toBe("partial");
		expect(properties.enhancement_error_type).toBe("Error");
		expect(properties.enhancement_error_message).toBe(extractionError.message);
		expect(properties.route_reason).toBe("LiteParse projection retained after enhancement failed.");

		expect(error).not.toHaveBeenCalled();
		expect(info.mock.calls[0]?.[0]).toMatchObject({
			enhancement_error_message: extractionError.message,
			error_message: extractionError.message,
			outcome: "partial",
		});
		expect(mocks.captureException).not.toHaveBeenCalled();
	});

	it("records no enhancement error when the enhanced pass succeeds", () => {
		vi.spyOn(console, "info").mockImplementation(() => {});

		recordWorkspaceFileExtractionOutcome({
			durationMs: 2_000,
			enhancement: {
				creditsUsed: 3,
				durationMs: 1_700,
				outcome: "success",
				pageCount: 3,
				parseMs: 1_500,
				provider: "firecrawl_pdf",
				providerMode: "ocr",
				queuedMs: 200,
				routeReason: "Scanned pages need OCR.",
			},
			instanceId: "wf_2",
			liteParse: {
				durationMs: 300,
				markdownLength: 4_096,
				outcome: "success",
				pageCount: 3,
			},
			params,
			schedule,
		});

		const properties = mocks.captureEvent.mock.calls[0]?.[0].properties;
		expect(properties.outcome).toBe("success");
		expect(properties.enhancement_error_message).toBeNull();
		expect(properties.enhancement_error_type).toBeNull();
	});

	it("carries the message and captures the failure when both stages fail", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		recordWorkspaceFileExtractionOutcome({
			durationMs: 900,
			enhancement: { creditsUsed: null, durationMs: 600, error: extractionError, outcome: "error" },
			instanceId: "wf_3",
			liteParse: {
				durationMs: 300,
				errorMessage: "LiteParse returned invalid NDJSON.",
				errorType: "Error",
				outcome: "error",
			},
			params,
			schedule,
		});

		const properties = mocks.captureEvent.mock.calls[0]?.[0].properties;
		expect(properties.outcome).toBe("error");
		expect(properties.enhancement_error_message).toBe(extractionError.message);
		expect(mocks.captureException).toHaveBeenCalledTimes(1);
	});
});
