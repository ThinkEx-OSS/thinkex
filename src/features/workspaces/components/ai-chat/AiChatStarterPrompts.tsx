import { Button } from "#/components/ui/button";
import {
	type AiChatStarterPrompt,
	getAiChatStarterPrompts,
} from "#/features/workspaces/components/ai-chat/ai-chat-starter-prompts";
import { useWorkspaceMutationAccess } from "#/features/workspaces/components/workspace-mutation-access";
import type { WorkspaceAiContextScope } from "#/features/workspaces/model/workspace-ai-context-types";

/**
 * Empty-chat suggestions. Recomputed from the live context, so selecting an
 * item or highlighting a passage visibly changes what is offered — the cue
 * that selection is how the AI is pointed at something.
 */
export default function AiChatStarterPrompts({
	context,
	onPick,
}: {
	context: WorkspaceAiContextScope;
	onPick: (prompt: AiChatStarterPrompt) => void;
}) {
	const { capabilities } = useWorkspaceMutationAccess();
	const { prompts, showContextHint } = getAiChatStarterPrompts(context, {
		canWrite: capabilities.canMutateContent,
	});

	if (prompts.length === 0) {
		return null;
	}

	return (
		<div className="flex max-w-sm flex-col items-center gap-3">
			<div className="flex flex-wrap justify-center gap-2">
				{prompts.map((prompt) => (
					<Button
						key={prompt.id}
						className="rounded-full font-normal text-muted-foreground hover:text-foreground"
						size="sm"
						variant="outline"
						onClick={() => onPick(prompt)}
					>
						{prompt.label}
					</Button>
				))}
			</div>
			{showContextHint ? (
				<p className="text-center text-xs text-muted-foreground/80">
					Select items or highlight text in your workspace to focus the AI on them.
				</p>
			) : null}
		</div>
	);
}
