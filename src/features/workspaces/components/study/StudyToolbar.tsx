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
import { useState } from "react";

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
									</DropdownMenuItem>
									<DropdownMenuItem
										variant="destructive"
										disabled={entryActions.deleteUnavailableReason !== undefined}
										onClick={entryActions.onDelete}
									>
										<Trash2 />
										{entryActions.deleteLabel}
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
						<WorkspaceToolbarIconButton
							aria-label={entryActions.editLabel}
							title={entryActions.editUnavailableReason ?? entryActions.editLabel}
							disabled={entryActions.editUnavailableReason !== undefined}
							onClick={entryActions.onEdit}
						>
							<Pencil />
						</WorkspaceToolbarIconButton>
						<WorkspaceToolbarIconButton
							aria-label={entryActions.deleteLabel}
							title={entryActions.deleteUnavailableReason ?? entryActions.deleteLabel}
							disabled={entryActions.deleteUnavailableReason !== undefined}
							onClick={entryActions.onDelete}
						>
							<Trash2 />
						</WorkspaceToolbarIconButton>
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
