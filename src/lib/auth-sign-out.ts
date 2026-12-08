import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";

import { authClient } from "#/lib/auth-client";
import { removeAuthSession } from "#/lib/session-query";

interface ClearLocalAuthSessionInput {
	queryClient: QueryClient;
	router: AnyRouter;
	navigate: (options: NavigateOptions) => Promise<void>;
	replace?: boolean;
}

export async function clearLocalAuthSession(input: ClearLocalAuthSessionInput) {
	input.queryClient.clear();
	removeAuthSession(input.queryClient);
	await input.router.invalidate();
	await input.navigate({ to: "/", replace: input.replace });
}

export async function signOutCurrentUser(input: ClearLocalAuthSessionInput) {
	await authClient.signOut();
	await clearLocalAuthSession(input);
}

/**
 * Signs out, then straight back in with Google, whose account picker lets the
 * user choose another account. On an MCP approval page the oauth provider
 * client attaches the signed authorization request to the sign-in, so the
 * connection resumes as the chosen account instead of landing on `callbackURL`.
 */
export async function switchGoogleAccount(queryClient: QueryClient, callbackURL: string) {
	const signOut = await authClient.signOut();
	if (signOut.error) throw new Error(signOut.error.message ?? "Unable to sign out.");
	// Drop the cached session now, so a failed sign-in leaves the page signed out
	// and able to retry rather than still showing the old account.
	queryClient.clear();
	removeAuthSession(queryClient);
	const signIn = await authClient.signIn.social({ provider: "google", callbackURL });
	if (signIn.error) throw new Error(signIn.error.message ?? "Unable to sign in with Google.");
}
