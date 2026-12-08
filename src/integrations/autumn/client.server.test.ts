import { afterEach, describe, expect, it, vi } from "vitest";

import { withAutumnCustomer } from "#/integrations/autumn/client.server";
import { checkAutumnBalance, trackAutumnBalance } from "#/integrations/autumn/rest";

vi.mock("#/integrations/observability/operational-events", () => ({
	recordOperationalFailure: () => {},
}));

vi.mock("#/db/server", () => ({
	createDbContext: async () => ({
		db: {
			select: () => ({
				from: () => ({
					where: () => ({
						limit: async () => [
							{
								createdAt: new Date("2026-01-01T00:00:00Z"),
								email: "ada@example.com",
								emailVerified: true,
								isAnonymous: false,
								name: "Ada",
							},
						],
					}),
				}),
			}),
		},
		dispose: async () => {},
	}),
}));

const USER_ID = "existing_thinkex_user";
const SECRET_KEY = "am_sk_test";

afterEach(() => {
	vi.unstubAllGlobals();
});

function stubAutumn(responses: Response[]) {
	const calls: { path: string; body: Record<string, unknown> }[] = [];
	vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
		calls.push({
			path: new URL(url).pathname.split("/").at(-1) ?? "",
			body: JSON.parse(init.body as string),
		});
		return responses.shift();
	});
	return calls;
}

const check = () =>
	checkAutumnBalance({ customerId: USER_ID, featureId: "file_uploads", secretKey: SECRET_KEY });

describe("withAutumnCustomer", () => {
	it("creates a missing customer with their profile and retries once", async () => {
		const calls = stubAutumn([
			new Response(JSON.stringify({ code: "customer_not_found" }), { status: 404 }),
			new Response(JSON.stringify({ id: USER_ID })),
			new Response(JSON.stringify({ allowed: true, balance: null })),
		]);

		await expect(withAutumnCustomer(USER_ID, SECRET_KEY, check)).resolves.toEqual({
			allowed: true,
			balance: null,
		});
		expect(calls.map((call) => call.path)).toEqual([
			"balances.check",
			"customers.get_or_create",
			"balances.check",
		]);
		expect(calls[1]?.body).toMatchObject({
			customer_id: USER_ID,
			email: "ada@example.com",
			name: "Ada",
		});
	});

	it("makes a single request when the customer exists", async () => {
		const calls = stubAutumn([new Response(JSON.stringify({ allowed: false, balance: null }))]);

		await expect(withAutumnCustomer(USER_ID, SECRET_KEY, check)).resolves.toEqual({
			allowed: false,
			balance: null,
		});
		expect(calls.map((call) => call.path)).toEqual(["balances.check"]);
	});

	it("rethrows other Autumn errors without creating a customer", async () => {
		const calls = stubAutumn([
			new Response(JSON.stringify({ code: "rate_limited" }), { status: 429 }),
		]);

		await expect(withAutumnCustomer(USER_ID, SECRET_KEY, check)).rejects.toThrow("429");
		expect(calls.map((call) => call.path)).toEqual(["balances.check"]);
	});

	// Async track answers 202 for an unknown customer and drops the event, so
	// tracking must be synchronous for the recovery to ever run.
	it("tracks synchronously so a missing customer is recovered", async () => {
		const calls = stubAutumn([
			new Response(JSON.stringify({ code: "customer_not_found" }), { status: 404 }),
			new Response(JSON.stringify({ id: USER_ID })),
			new Response(JSON.stringify({ value: 1 })),
		]);

		await withAutumnCustomer(USER_ID, SECRET_KEY, () =>
			trackAutumnBalance({ customerId: USER_ID, featureId: "file_uploads", secretKey: SECRET_KEY }),
		);

		expect(calls.map((call) => call.path)).toEqual([
			"balances.track",
			"customers.get_or_create",
			"balances.track",
		]);
		expect(calls[0]?.body).toMatchObject({ async: false });
	});
});
