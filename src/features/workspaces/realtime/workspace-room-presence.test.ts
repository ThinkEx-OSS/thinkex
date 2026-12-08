import { describe, expect, it } from "vitest";

import {
	getWorkspaceRoomUserFromHeaders,
	setWorkspaceRoomUserHeaders,
} from "#/features/workspaces/realtime/workspace-room-presence";

describe("workspace room user headers", () => {
	it.each([true, false])("carry isPro=%s from the route into the room", (isPro) => {
		const user = { id: "user_1", name: "Ada", image: null, isPro };
		const request = setWorkspaceRoomUserHeaders(new Request("https://thinkex.test/room"), user);

		expect(getWorkspaceRoomUserFromHeaders(request)).toEqual(user);
	});
});
