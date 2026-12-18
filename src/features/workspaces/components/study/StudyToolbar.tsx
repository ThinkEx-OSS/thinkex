import {
	List,
	LoaderCircle,
	Pencil,
	Plus,
	RotateCcw,
	Shuffle,
	Trash2,
	XCircle,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#/components/ui/alert-dialog";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import {
	WorkspaceResponsiveToolbar,
	WorkspaceToolbarIconButton,
	WorkspaceToolbarTextButton,
} from "#/features/workspaces/components/WorkspaceToolbar";
import { cn } from "#/lib/utils";

export type StudyMode = "all" | "missed";

/** The per-type copy on an otherwise identical study toolbar. */
export interface StudyToolbarLabels {
	allLabel: string;
	mobileLabel: string;
	resetAriaLabel: string;
	resetDescription: string;
	resetTitle: string;
}

/** Manual add/edit/delete for the entries of a set, shown to people who can edit it. */
export interface StudyToolbarEntryActions {
	addLabel: string;
	deleteLabel: string;
	/** Why deleting is unavailable, e.g. the set's last entry; omit when it is available. */
	deleteUnavailableReason?: string;
	editLabel: string;
	/** Why editing is unavailable, e.g. no entry is open; omit when it is available. */
	editUnavailableReason?: string;
	onAdd: () => void;
	onDelete: () => void;
	onEdit: () => void;
}

export function StudyToolbar({
	canReset,
	entryActions,
	isResetting,
	labels,
	missedCount,
	mode,
	shuffled,
	onModeChange,
	onReset,
	onShuffleToggle,
}: {
	canReset: boolean;
	entryActions?: StudyToolbarEntryActions;
	isResetting: boolean;
	labels: StudyToolbarLabels;
	missedCount: number;
	mode: StudyMode;
	shuffled: boolean;
	onModeChange: (mode: StudyMode) => void;
	onReset: () => void;
	onShuffleToggle: () => void;
}) {
	const [isConfirmingReset, setIsConfirmingReset] = useState(false);
	return (
		<>
			<WorkspaceResponsiveToolbar
				mobileLabel={labels.mobileLabel}
				scrollable
				mobileContent={
					<>
						<StudyModeItems
							allLabel={labels.allLabel}
							missedCount={missedCount}
							mode={mode}
							onModeChange={onModeChange}
						/>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem onClick={onShuffleToggle}>
								<Shuffle />
								Shuffle
								{shuffled ? (
									<span className="ml-auto text-xs text-muted-foreground">On</span>
								) : null}
							</DropdownMenuItem>
							<DropdownMenuItem
								disabled={!canReset || isResetting}
								onClick={() => setIsConfirmingReset(true)}
							>
								{isResetting ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}
								Reset progress…
							</DropdownMenuItem>
						</DropdownMenuGroup>
						{entryActions ? (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuGroup>
									<DropdownMenuItem onClick={entryActions.onAdd}>
										<Plus />
										{entryActions.addLabel}
									</DropdownMenuItem>
									<DropdownMenuItem
										disabled={entryActions.editUnavailableReason !== undefined}
										onClick={entryActions.onEdit}
									>
										<Pencil />
										{entryActions.editLabel}
										<UnavailableReason reason={entryActions.editUnavailableReason} />
									</DropdownMenuItem>
									<DropdownMenuItem
										variant="destructive"
										disabled={entryActions.deleteUnavailableReason !== undefined}
										onClick={entryActions.onDelete}
									>
										<Trash2 />
										{entryActions.deleteLabel}
										<UnavailableReason reason={entryActions.deleteUnavailableReason} />
									</DropdownMenuItem>
								</DropdownMenuGroup>
							</>
						) : null}
					</>
				}
			>
				<DropdownMenu>
					<DropdownMenuTrigger render={<WorkspaceToolbarTextButton />}>
						{mode === "all" ? <List /> : <XCircle />}
						{mode === "all" ? labels.allLabel : "Missed"}
					</DropdownMenuTrigger>
					<DropdownMenuContent className="w-48" align="end">
						<StudyModeItems
							allLabel={labels.allLabel}
							missedCount={missedCount}
							mode={mode}
							onModeChange={onModeChange}
						/>
					</DropdownMenuContent>
				</DropdownMenu>
				<WorkspaceToolbarTextButton
					aria-pressed={shuffled}
					className={cn(shuffled && "bg-accent text-foreground")}
					onClick={onShuffleToggle}
				>
					<Shuffle />
					Shuffle
				</WorkspaceToolbarTextButton>
				<WorkspaceToolbarIconButton
					aria-label={labels.resetAriaLabel}
					title="Reset progress"
					disabled={!canReset || isResetting}
					onClick={() => setIsConfirmingReset(true)}
				>
					{isResetting ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}
				</WorkspaceToolbarIconButton>
				{entryActions ? (
					<>
						<WorkspaceToolbarTextButton onClick={entryActions.onAdd}>
							<Plus />
							{entryActions.addLabel}
						</WorkspaceToolbarTextButton>
						<EntryActionIconButton
							label={entryActions.editLabel}
							unavailableReason={entryActions.editUnavailableReason}
							onClick={entryActions.onEdit}
						>
							<Pencil />
						</EntryActionIconButton>
						<EntryActionIconButton
							label={entryActions.deleteLabel}
							unavailableReason={entryActions.deleteUnavailableReason}
							onClick={entryActions.onDelete}
						>
							<Trash2 />
						</EntryActionIconButton>
					</>
				) : null}
			</WorkspaceResponsiveToolbar>
			<AlertDialog open={isConfirmingReset} onOpenChange={setIsConfirmingReset}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{labels.resetTitle}</AlertDialogTitle>
						<AlertDialogDescription>{labels.resetDescription}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={isResetting}>Keep progress</AlertDialogCancel>
						<AlertDialogAction
							variant="destructive"
							disabled={isResetting}
							onClick={() => {
								setIsConfirmingReset(false);
								onReset();
							}}
						>
							Reset progress
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

/**
 * A disabled button takes no pointer events, so its own `title` never shows.
 * The reason goes on a wrapper that still receives hover, and into the
 * button's accessible name for screen readers.
 */
function EntryActionIconButton({
	children,
	label,
	unavailableReason,
	onClick,
}: {
	children: ReactNode;
	label: string;
	unavailableReason: string | undefined;
	onClick: () => void;
}) {
	const button = (
		<WorkspaceToolbarIconButton
			aria-label={unavailableReason ? `${label}: ${unavailableReason}` : label}
			title={unavailableReason ? undefined : label}
			disabled={unavailableReason !== undefined}
			onClick={onClick}
		>
			{children}
		</WorkspaceToolbarIconButton>
	);
	if (!unavailableReason) return button;
	return (
		<span className="inline-flex" title={unavailableReason}>
			{button}
		</span>
	);
}

function UnavailableReason({ reason }: { reason: string | undefined }) {
	if (!reason) return null;
	return <span className="ml-auto pl-2 text-xs text-muted-foreground">{reason}</span>;
}

function StudyModeItems({
	allLabel,
	missedCount,
	mode,
	onModeChange,
}: {
	allLabel: string;
	missedCount: number;
	mode: StudyMode;
	onModeChange: (mode: StudyMode) => void;
}) {
	return (
		<DropdownMenuGroup>
			<DropdownMenuRadioGroup
				value={mode}
				onValueChange={(value) => {
					if (value === "all" || value === "missed") onModeChange(value);
				}}
			>
				<DropdownMenuRadioItem value="all">
					<List />
					{allLabel}
				</DropdownMenuRadioItem>
				<DropdownMenuRadioItem value="missed" disabled={missedCount === 0}>
					<XCircle />
					Missed
				</DropdownMenuRadioItem>
			</DropdownMenuRadioGroup>
		</DropdownMenuGroup>
	);
}
