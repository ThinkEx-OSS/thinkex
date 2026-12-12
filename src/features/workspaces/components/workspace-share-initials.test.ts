import { describe, expect, it } from "vitest";

import { getInitials } from "#/features/workspaces/components/workspace-share-initials";

describe("getInitials", () => {
	it("uses the first letters of the first two words", () => {
		expect(getInitials("alex kim lee")).toBe("AK");
		expect(getInitials("  maya  ")).toBe("M");
	});

	it("falls back to ? for a blank name", () => {
		expect(getInitials("   ")).toBe("?");
		expect(getInitials("")).toBe("?");
	});
});
