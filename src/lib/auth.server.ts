import { env as workerEnv } from "cloudflare:workers";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { anonymous, jwt } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { oauthProvider, type OAuthOptions, type Scope } from "@better-auth/oauth-provider";
import { sql } from "drizzle-orm";

import { getMcpResource, mcpOAuthScopes } from "#/features/mcp/mcp-config";
import {
	purgeUserAccountResources,
	transferLinkedAccountResources,
} from "#/features/workspaces/durable-object-lifecycle";
import * as schema from "#/db/schema";
import { createDbContext } from "#/db/server";
import { capturePostHogServerEvent } from "#/integrations/posthog/server";
import { getAuthBaseURL, getAuthCookiePrefix, getTrustedAppOrigins } from "#/lib/app-origin";

const isProduction = import.meta.env.PROD;

type AuthEnvKey =
	| "AUTUMN_PROD_SECRET_KEY"
	| "AUTUMN_SECRET_KEY"
	| "BETTER_AUTH_SECRET"
	| "GOOGLE_CLIENT_ID"
	| "GOOGLE_CLIENT_SECRET";

type AuthRuntimeEnv = Record<AuthEnvKey, string | undefined>;
type Db = Awaited<ReturnType<typeof createDbContext>>["db"];

function getEnvString(name: AuthEnvKey) {
	const value = workerEnv[name];
	return value?.trim() || undefined;
}

function getAuthRuntimeEnv(): AuthRuntimeEnv {
	return {
		AUTUMN_PROD_SECRET_KEY: getEnvString("AUTUMN_PROD_SECRET_KEY"),
		AUTUMN_SECRET_KEY: getEnvString("AUTUMN_SECRET_KEY"),
		BETTER_AUTH_SECRET: getEnvString("BETTER_AUTH_SECRET"),
		GOOGLE_CLIENT_ID: getEnvString("GOOGLE_CLIENT_ID"),
		GOOGLE_CLIENT_SECRET: getEnvString("GOOGLE_CLIENT_SECRET"),
	};
}

function getAuthSecret(env: AuthRuntimeEnv) {
	const secret = env.BETTER_AUTH_SECRET;

	if (!secret) {
		throw new Error("BETTER_AUTH_SECRET is not configured. Set it before enabling authentication.");
	}

	return secret;
}

function getGoogleSocialProviders(env: AuthRuntimeEnv) {
	if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
		return {
			google: {
				clientId: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				prompt: "select_account" as const,
			},
		};
	}

	if (isProduction) {
		throw new Error("Google OAuth credentials are required in production.");
	}

	return {};
}

async function transferAnonymousUserData(
	database: Db,
	input: { anonymousUserId: string; newUserId: string },
) {
	if (input.anonymousUserId === input.newUserId) {
		return;
	}

	await database.transaction(async (transaction) => {
		await transaction.execute(sql`
			update ${schema.workspaceMembers}
			set role = 'owner', updated_at = now()
			where user_id = ${input.newUserId}
				and workspace_id in (
					select id from ${schema.workspaces}
					where owner_id = ${input.anonymousUserId}
				)
		`);
		await transaction.execute(sql`
			update workspace_members as linked_member
			set
				role = case
					when linked_member.role = 'owner'
						or (
							select anonymous_member.role
							from workspace_members anonymous_member
							where anonymous_member.workspace_id = linked_member.workspace_id
								and anonymous_member.user_id = ${input.anonymousUserId}
						) = 'owner' then 'owner'
					when linked_member.role = 'admin'
						or (
							select anonymous_member.role
							from workspace_members anonymous_member
							where anonymous_member.workspace_id = linked_member.workspace_id
								and anonymous_member.user_id = ${input.anonymousUserId}
						) = 'admin' then 'admin'
					when linked_member.role = 'editor'
						or (
							select anonymous_member.role
							from workspace_members anonymous_member
							where anonymous_member.workspace_id = linked_member.workspace_id
								and anonymous_member.user_id = ${input.anonymousUserId}
						) = 'editor' then 'editor'
					else 'viewer'
				end,
				last_opened_at = case
					when linked_member.last_opened_at is null then (
						select anonymous_member.last_opened_at
						from workspace_members anonymous_member
						where anonymous_member.workspace_id = linked_member.workspace_id
							and anonymous_member.user_id = ${input.anonymousUserId}
					)
					when (
						select anonymous_member.last_opened_at
						from workspace_members anonymous_member
						where anonymous_member.workspace_id = linked_member.workspace_id
							and anonymous_member.user_id = ${input.anonymousUserId}
					) is null then linked_member.last_opened_at
					when linked_member.last_opened_at >= (
						select anonymous_member.last_opened_at
						from workspace_members anonymous_member
						where anonymous_member.workspace_id = linked_member.workspace_id
							and anonymous_member.user_id = ${input.anonymousUserId}
					) then linked_member.last_opened_at
					else (
						select anonymous_member.last_opened_at
						from workspace_members anonymous_member
						where anonymous_member.workspace_id = linked_member.workspace_id
							and anonymous_member.user_id = ${input.anonymousUserId}
					)
				end,
				updated_at = now()
			where linked_member.user_id = ${input.newUserId}
				and exists (
					select 1
					from workspace_members anonymous_member
					where anonymous_member.workspace_id = linked_member.workspace_id
						and anonymous_member.user_id = ${input.anonymousUserId}
				)
		`);
		await transaction.execute(sql`
			delete from ${schema.workspaceMembers}
			where user_id = ${input.anonymousUserId}
				and exists (
					select 1
					from ${schema.workspaceMembers} existing_member
					where existing_member.workspace_id = ${schema.workspaceMembers.workspaceId}
						and existing_member.user_id = ${input.newUserId}
				)
		`);
		await transaction.execute(sql`
			update ${schema.workspaceMembers}
			set user_id = ${input.newUserId}, updated_at = now()
			where user_id = ${input.anonymousUserId}
		`);
		await transaction.execute(sql`
			update ${schema.workspaces}
			set owner_id = ${input.newUserId}, updated_at = now()
			where owner_id = ${input.anonymousUserId}
		`);
		await transaction.execute(sql`
			update ${schema.workspaceInvites}
			set created_by_user_id = ${input.newUserId}, updated_at = now()
			where created_by_user_id = ${input.anonymousUserId}
		`);
	});
}

export function createAuth(database: Db, env: AuthRuntimeEnv) {
	const baseURL = getAuthBaseURL();
	const appOrigin =
		typeof baseURL === "string" ? baseURL : (baseURL.fallback ?? "http://localhost:3000");
	const mcpResource = getMcpResource(appOrigin);

	return betterAuth({
		database: drizzleAdapter(database, {
			provider: "pg",
			schema,
		}),
		secret: getAuthSecret(env),
		baseURL,
		disabledPaths: ["/token"],
		trustedOrigins: getTrustedAppOrigins(typeof baseURL === "string" ? baseURL : baseURL.fallback),
		session: {
			expiresIn: 60 * 60 * 24 * 90,
			updateAge: 60 * 60 * 24,
			cookieCache: {
				enabled: true,
				maxAge: 5 * 60,
			},
		},
		rateLimit: {
			enabled: isProduction,
			storage: "database",
		},
		advanced: {
			cookiePrefix: getAuthCookiePrefix(),
			ipAddress: {
				ipAddressHeaders: ["cf-connecting-ip"],
			},
		},
		socialProviders: getGoogleSocialProviders(env),
		plugins: [
			...(import.meta.env.DEV
				? [
						anonymous({
							emailDomainName: "anonymous.thinkex.app",
							generateName: () => "Guest",
							onLinkAccount: async ({ anonymousUser, newUser }) => {
								const transferInput = {
									anonymousUserId: anonymousUser.user.id,
									newUserId: newUser.user.id,
								};

								await transferAnonymousUserData(database, transferInput);
								await transferLinkedAccountResources(transferInput);
							},
						}),
					]
				: []),
			jwt({ disableSettingJwtHeader: true }),
			oauthProvider({
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				// MCP clients register without `application_type`. Infer it from the
				// redirect URIs so native clients (cursor://, loopback http) validate
				// as native instead of failing the https-only web rules.
				clientRegistrationDefaultApplicationType: "infer",
				clientRegistrationDefaultScopes: [...mcpOAuthScopes],
				consentPage: "/oauth/consent",
				grantTypes: ["authorization_code", "refresh_token"],
				loginPage: "/login",
				scopes: [...mcpOAuthScopes],
				// The MCP endpoint is the only protected resource, and MCP clients send
				// it as the RFC 8707 `resource` on every authorize and token request.
				// Any registered client may request it, so per-client links add nothing.
				resources: [{ identifier: mcpResource, name: "ThinkEx MCP" }],
				enforcePerClientResources: false,
				// Auth is built per request on Workers; seed the resource once per isolate.
				resourceSeedScope: "process",
				// `oauthProvider` takes its options as a generic, which skips excess
				// property checks. `satisfies` restores them, so an option removed in
				// an upgrade fails the typecheck instead of being silently ignored.
			} satisfies OAuthOptions<Scope[]>),
			tanstackStartCookies(),
		],
		databaseHooks: {
			user: {
				create: {
					// Fires once when a brand-new user row is inserted (first-ever
					// signup), not on repeat logins. Guest sign-in is a dev-only
					// convenience, so we skip anonymous users.
					after: async (createdUser) => {
						const isAnonymous = "isAnonymous" in createdUser && Boolean(createdUser.isAnonymous);

						if (isAnonymous) {
							return;
						}

						capturePostHogServerEvent({
							distinctId: createdUser.id,
							event: "user signed up",
							personProperties: {
								email: createdUser.email,
								name: createdUser.name,
							},
							properties: { method: "google" },
						});
					},
				},
			},
		},
		user: {
			// Written only by the billing sync, never by sign-up or profile updates.
			additionalFields: {
				isPro: { type: "boolean", defaultValue: false, input: false },
			},
			deleteUser: {
				enabled: true,
				beforeDelete: async (user) => {
					await purgeUserAccountResources(user.id);
				},
			},
		},
	});
}

export async function withAuth<T>(run: (auth: ReturnType<typeof createAuth>) => Promise<T>) {
	const dbContext = await createDbContext();
	const auth = createAuth(dbContext.db, getAuthRuntimeEnv());

	try {
		return await run(auth);
	} finally {
		await dbContext.dispose();
	}
}
