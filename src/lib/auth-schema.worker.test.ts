import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { createAuth } from "#/lib/auth.server";

// Better Auth checks the Drizzle schema against every table and column its
// plugins write, and fails every auth request when one is missing. Upgrades
// that add fields must ship a schema change and migration with them.
describe("auth database schema", () => {
	it("holds every table and column Better Auth writes", async () => {
		Object.assign(env, { BETTER_AUTH_URL: "http://localhost:3000" });
		const auth = createAuth({} as Parameters<typeof createAuth>[0], {
			AUTUMN_PROD_SECRET_KEY: undefined,
			AUTUMN_SECRET_KEY: undefined,
			BETTER_AUTH_SECRET: "test-secret-with-enough-length-0123456789",
			GOOGLE_CLIENT_ID: undefined,
			GOOGLE_CLIENT_SECRET: undefined,
		});

		await expect(
			auth.api.getSession({ headers: new Headers({ cookie: "session_token=unsigned" }) }),
		).resolves.toBeNull();
	});
});
