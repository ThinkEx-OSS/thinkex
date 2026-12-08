import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { and, eq, ne } from "drizzle-orm";

import { user } from "#/db/schema";
import { createDbContext } from "#/db/server";
import { getAutumnCustomerFields } from "#/integrations/autumn/client.server";
import {
	attachAutumnPlan,
	getOrCreateAutumnCustomer,
	openAutumnCustomerPortal,
	type AutumnBalance,
	type AutumnCustomer,
} from "#/integrations/autumn/rest";
import { resolveAutumnSecretKey } from "#/integrations/autumn/secret-key";
import { recordOperationalFailure } from "#/integrations/observability/operational-events";
import { getAppOrigin } from "#/lib/app-origin";
import { withAuth } from "#/lib/auth.server";

/**
 * What the plan UI needs, and nothing else. Autumn's customer response carries
 * invoices, entities, referrals and rewards we never render, and it is the
 * secret key that fetches it — so the shape is narrowed here rather than passed
 * through to the browser wholesale.
 */
export interface WorkspaceBillingState {
	balances: Record<string, Pick<AutumnBalance, "granted" | "next_reset_at" | "remaining">>;
	isPro: boolean;
}

// Both ids, though only monthly is ever sold: an existing annual subscriber
// must still read as Pro rather than being shown Free.
const PRO_PLAN_IDS = {
	annual: "pro_annual",
	monthly: "pro",
} as const;

// Scheduled plans sit in the same array as active ones and the status enum is
// open, so only an explicitly active Pro counts.
function isProCustomer(customer: AutumnCustomer) {
	return customer.subscriptions.some(
		(subscription) =>
			Object.values(PRO_PLAN_IDS).some((planId) => planId === subscription.plan_id) &&
			subscription.status === "active",
	);
}

async function getSignedInUser() {
	return await withAuth(async (auth) => {
		const session = await auth.api.getSession({ headers: getRequestHeaders() });

		return session?.user ?? null;
	});
}

/**
 * Copies the plan onto the user row, which is what other members read for the
 * crown (member lists and presence). Piggybacks on the billing fetch every
 * signed-in tab already makes, so an upgrade lands as soon as checkout returns
 * and a lapse lands the next time that user opens the app. Only writes when the
 * session disagrees, so the steady state costs nothing. A failure is logged,
 * not thrown: a missing crown must never take the plan panel down with it.
 */
async function syncUserIsPro(userId: string, isPro: boolean) {
	let dbContext: Awaited<ReturnType<typeof createDbContext>> | undefined;

	try {
		dbContext = await createDbContext();
		// The guard makes repeats free while the cached session still disagrees.
		await dbContext.db
			.update(user)
			.set({ isPro })
			.where(and(eq(user.id, userId), ne(user.isPro, isPro)));
	} catch (error) {
		recordOperationalFailure({ distinctId: userId, error, event: "billing_is_pro_sync" });
	} finally {
		await dbContext?.dispose();
	}
}

export const getWorkspaceBillingStateFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<WorkspaceBillingState | null> => {
		const signedInUser = await getSignedInUser();
		const secretKey = resolveAutumnSecretKey(env);

		if (!signedInUser || !secretKey) {
			return null;
		}

		// getOrCreate rather than get: this is usually the first billing call a
		// new user makes, so it is where their Autumn customer gets its profile.
		const customer = await getOrCreateAutumnCustomer({
			customerId: signedInUser.id,
			secretKey,
			...(await getAutumnCustomerFields(signedInUser.id)),
		});
		const isPro = isProCustomer(customer);

		if (isPro !== signedInUser.isPro) {
			await syncUserIsPro(signedInUser.id, isPro);
		}

		return {
			balances: Object.fromEntries(
				Object.entries(customer.balances).flatMap(([featureId, balance]) =>
					balance
						? [
								[
									featureId,
									{
										granted: balance.granted,
										next_reset_at: balance.next_reset_at,
										remaining: balance.remaining,
									},
								],
							]
						: [],
				),
			),
			isPro,
		};
	},
);

/**
 * Returns a URL for the browser to follow rather than redirecting here: the
 * caller is a button inside a dialog, and a server redirect would tear the whole
 * page down before Stripe answered.
 */
export const startProCheckoutFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{ url: string | null }> => {
		const userId = (await getSignedInUser())?.id;
		const secretKey = resolveAutumnSecretKey(env);

		if (!userId || !secretKey) {
			return { url: null };
		}

		const result = await attachAutumnPlan({
			checkoutSessionParams: {
				// Checkout accepts any active Stripe promotion code, so discounts can
				// be run from the Stripe dashboard without a deploy.
				allow_promotion_codes: true,
				// A fully discounted first period still has to renew at the normal
				// price, so Checkout must collect a payment method regardless.
				payment_method_collection: "always",
			},
			customerId: userId,
			planId: PRO_PLAN_IDS.monthly,
			redirectMode: "always",
			secretKey,
			// Return with the plan dialog open so the updated plan is visible.
			successUrl: `${getAppOrigin()}/home?upgrade=true`,
		});

		return { url: result.payment_url };
	},
);

export const openBillingPortalFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{ url: string | null }> => {
		const userId = (await getSignedInUser())?.id;
		const secretKey = resolveAutumnSecretKey(env);

		if (!userId || !secretKey) {
			return { url: null };
		}

		const result = await openAutumnCustomerPortal({
			customerId: userId,
			returnUrl: `${getAppOrigin()}/home?settings=plan`,
			secretKey,
		});

		return { url: result.url };
	},
);
