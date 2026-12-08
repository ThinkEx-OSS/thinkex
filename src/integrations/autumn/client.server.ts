import { eq } from "drizzle-orm";

import { user } from "#/db/schema";
import { createDbContext } from "#/db/server";
import {
	getOrCreateAutumnCustomer,
	isAutumnCustomerNotFound,
	trackAutumnBalance,
} from "#/integrations/autumn/rest";
import { resolveAutumnSecretKey } from "#/integrations/autumn/secret-key";
import { recordOperationalFailure } from "#/integrations/observability/operational-events";

export interface AutumnCustomerFields {
	email?: string;
	metadata: {
		account_type?: "anonymous" | "registered";
		email_verified?: boolean;
		source: "thinkex";
		user_created_at?: string;
	};
	name?: string;
}

const DEFAULT_AUTUMN_CUSTOMER_FIELDS = {
	metadata: {
		source: "thinkex",
	},
} as const satisfies AutumnCustomerFields;

/**
 * Runs an Autumn call for a user. Check and track fail with customer_not_found
 * for anyone Autumn has never seen, so the first call
 * creates them once, with their profile, and retries. Every later call is a
 * single request with no database read.
 */
export async function withAutumnCustomer<T>(
	userId: string,
	secretKey: string,
	call: () => Promise<T>,
): Promise<T> {
	try {
		return await call();
	} catch (error) {
		if (!isAutumnCustomerNotFound(error)) {
			throw error;
		}

		await getOrCreateAutumnCustomer({
			customerId: userId,
			secretKey,
			...(await getAutumnCustomerFields(userId)),
		});

		return call();
	}
}

export async function getAutumnCustomerFields(userId: string): Promise<AutumnCustomerFields> {
	let dbContext: Awaited<ReturnType<typeof createDbContext>> | undefined;

	try {
		dbContext = await createDbContext();

		const [row] = await dbContext.db
			.select({
				createdAt: user.createdAt,
				email: user.email,
				emailVerified: user.emailVerified,
				isAnonymous: user.isAnonymous,
				name: user.name,
			})
			.from(user)
			.where(eq(user.id, userId))
			.limit(1);

		if (!row) {
			return DEFAULT_AUTUMN_CUSTOMER_FIELDS;
		}

		const isAnonymous = Boolean(row.isAnonymous);

		return {
			...(isAnonymous ? {} : getNamedCustomerFields(row)),
			metadata: {
				...DEFAULT_AUTUMN_CUSTOMER_FIELDS.metadata,
				account_type: isAnonymous ? "anonymous" : "registered",
				email_verified: row.emailVerified,
				user_created_at: row.createdAt.toISOString(),
			},
		};
	} catch (error) {
		recordOperationalFailure({
			distinctId: userId,
			error,
			event: "autumn_customer_fields",
		});

		return DEFAULT_AUTUMN_CUSTOMER_FIELDS;
	} finally {
		await dbContext?.dispose();
	}
}

function getNamedCustomerFields(row: { email: string; name: string }) {
	return {
		email: row.email.trim() || undefined,
		name: row.name.trim() || undefined,
	};
}

export interface TrackAutumnUsageInput {
	env: Cloudflare.Env;
	/** Operational event name, used for both the partial log and the failure. */
	event: string;
	featureId: string;
	/** Sent to Autumn, and mirrored into the operational log. */
	properties: Record<string, boolean | number | string | null>;
	userId: string;
}

/**
 * Records one unit of usage. Shared because the customer recovery and failure
 * handling are identical for every metered feature — only the feature id and
 * properties differ.
 */
export async function trackAutumnUsage(input: TrackAutumnUsageInput) {
	const secretKey = resolveAutumnSecretKey(input.env);

	if (!secretKey) {
		return;
	}

	const fields = { ...input.properties, feature_id: input.featureId, user_id: input.userId };

	try {
		await withAutumnCustomer(input.userId, secretKey, () =>
			trackAutumnBalance({
				customerId: input.userId,
				featureId: input.featureId,
				properties: input.properties,
				secretKey,
			}),
		);
	} catch (error) {
		recordOperationalFailure({ distinctId: input.userId, error, event: input.event, fields });
	}
}
