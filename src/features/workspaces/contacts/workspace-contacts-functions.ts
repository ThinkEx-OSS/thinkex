import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
	hideInviteSuggestion,
	listWorkspaceInviteSuggestions,
} from "#/features/workspaces/contacts/workspace-contacts.server";
import { workspaceIdInputSchema } from "#/features/workspaces/contracts";
import { maxInviteEmailLength } from "#/features/workspaces/invites/workspace-invite-rules";
import { withWorkspaceDb } from "#/features/workspaces/server/workspace-db";

const hideInviteSuggestionInputSchema = z.object({
	// Same bound as invite creation, so every stored suggestion can be hidden.
	email: z.string().min(1).max(maxInviteEmailLength),
});

export const listWorkspaceInviteSuggestionsFn = createServerFn({ method: "GET" })
	.validator(workspaceIdInputSchema)
	.handler(async ({ data }) =>
		withWorkspaceDb(({ db, userId }) =>
			listWorkspaceInviteSuggestions(db, {
				workspaceId: data.workspaceId,
				userId,
			}),
		),
	);

export const hideInviteSuggestionFn = createServerFn({ method: "POST" })
	.validator(hideInviteSuggestionInputSchema)
	.handler(async ({ data }) =>
		withWorkspaceDb(({ db, userId }) => hideInviteSuggestion(db, { userId, email: data.email })),
	);
