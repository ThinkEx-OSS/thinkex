import type * as React from "react";

import { cn } from "#/lib/utils.ts";

/**
 * Sets a crown on a Pro user's avatar. The crown is drawn in the avatar's own
 * 100×100 space with a base that follows an arc just outside the rim, so it
 * scales with any avatar size and always leaves the same thin gap.
 *
 * A wrapper rather than an AvatarBadge because Avatar clips its children, and
 * the crown has to sit above the rim. z-10 keeps it over the next avatar in an
 * overlapping AvatarGroup.
 */
export function ProCrown({
	children,
	className,
	isPro,
}: {
	children: React.ReactNode;
	className?: string;
	isPro: boolean;
}) {
	return (
		<span className={cn("relative inline-flex shrink-0", className)}>
			{children}
			{isPro ? (
				<svg
					aria-label="Pro"
					role="img"
					viewBox="0 0 100 100"
					className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible fill-amber-400 stroke-amber-400 dark:fill-amber-300 dark:stroke-amber-300"
				>
					<path
						d="M24.2 1.4 L19.8 -23 L39.2 -14.2 L50 -27 L60.8 -14.2 L80.2 -23 L75.8 1.4 A55 55 0 0 0 24.2 1.4Z"
						strokeLinejoin="round"
						strokeWidth={4}
					/>
				</svg>
			) : null}
		</span>
	);
}
