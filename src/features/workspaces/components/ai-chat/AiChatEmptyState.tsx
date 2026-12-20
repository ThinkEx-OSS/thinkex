import type { ReactNode } from "react";

import ThinkExLogo from "#/components/ThinkExLogo";

/**
 * An empty chat: no rows to draw, and no error standing in for the first
 * reply (a failed first send shows its error row instead).
 */
export function isAiChatEmptyStateVisible(input: { hasAssistantError: boolean; rowCount: number }) {
	return input.rowCount === 0 && !input.hasAssistantError;
}

/**
 * Overlays the transcript, letting clicks through to the scroller beneath;
 * only `children` (e.g. starter prompts) take them back.
 */
export default function AiChatEmptyState({ children }: { children?: ReactNode }) {
	return (
		<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
			<div className="flex flex-col items-center justify-center gap-3">
				<ThinkExLogo size={32} />
				<p className="text-sm text-muted-foreground">Start a new chat</p>
				{children ? <div className="pointer-events-auto mt-1">{children}</div> : null}
			</div>
		</div>
	);
}
