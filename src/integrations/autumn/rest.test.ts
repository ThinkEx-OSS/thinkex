import { afterEach, describe, expect, it, vi } from "vitest";

import { attachAutumnPlan } from "#/integrations/autumn/rest";

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("attachAutumnPlan", () => {
	it("passes an auto-applied promotion code into Stripe checkout through Autumn", async () => {
		let body: Record<string, unknown> | undefined;
		vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
			if (typeof init?.body !== "string") {
				throw new TypeError("Expected a JSON request body");
			}
			body = JSON.parse(init.body);
			return new Response(JSON.stringify({ payment_url: "https://checkout.stripe.com/test" }));
		});

		await attachAutumnPlan({
			checkoutSessionParams: { payment_method_collection: "always" },
			customerId: "discounted_user",
			planId: "pro_annual",
			promotionCode: "PROMO2026",
			redirectMode: "always",
			secretKey: "am_sk_test",
		});

		expect(body).toMatchObject({
			checkout_session_params: { payment_method_collection: "always" },
			discounts: [{ promotion_code: "PROMO2026" }],
			plan_id: "pro_annual",
			redirect_mode: "always",
		});
	});
});
