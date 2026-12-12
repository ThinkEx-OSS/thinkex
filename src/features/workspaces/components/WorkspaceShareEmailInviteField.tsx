import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail, Send, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { WorkspaceShareRoleMenu } from "#/features/workspaces/components/WorkspaceShareRoleMenu";
import { getInitials } from "#/features/workspaces/components/workspace-share-initials";
import {
	getWorkspaceEmailInvitesQueryKey,
	getWorkspaceInviteSuggestionsQueryKey,
	getWorkspaceInviteSuggestionsQueryOptions,
} from "#/features/workspaces/components/workspace-share-queries";
import {
	filterInviteSuggestions,
	getDefaultHighlightIndex,
	getInviteSuggestionKeyAction,
	type WorkspaceInviteSuggestion,
} from "#/features/workspaces/contacts/invite-suggestions";
import { hideInviteSuggestionFn } from "#/features/workspaces/contacts/workspace-contacts-functions";
import type { WorkspaceMembershipRole } from "#/features/workspaces/contracts";
import { createWorkspaceEmailInvitesFn } from "#/features/workspaces/invites/workspace-invite-functions";
import {
	getDefaultInviteRole,
	getGrantableInviteRoles,
	isValidInviteEmail,
	normalizeInviteEmail,
} from "#/features/workspaces/invites/workspace-invite-rules";
import { cn } from "#/lib/utils";

export function WorkspaceShareEmailInviteField({
	membershipRole,
	workspaceId,
}: {
	membershipRole: WorkspaceMembershipRole;
	workspaceId: string;
}) {
	const queryClient = useQueryClient();
	const inputRef = useRef<HTMLInputElement>(null);
	const grantableRoles = getGrantableInviteRoles(membershipRole);
	const [draftEmails, setDraftEmails] = useState<string[]>([]);
	const [inputValue, setInputValue] = useState("");
	const [inviteRoleSelection, setInviteRoleSelection] = useState<WorkspaceMembershipRole>(() =>
		getDefaultInviteRole(membershipRole),
	);
	const inviteRole = grantableRoles.includes(inviteRoleSelection)
		? inviteRoleSelection
		: getDefaultInviteRole(membershipRole);

	const suggestionsListId = useId();
	const [isInputFocused, setIsInputFocused] = useState(false);
	const [areSuggestionsDismissed, setAreSuggestionsDismissed] = useState(false);
	// Held by email, not position: the list can refresh underneath (tab focus,
	// a finished invite), and Enter must add the person who was highlighted or
	// nobody. Null means nothing is highlighted, so Enter keeps its usual meaning.
	const [highlightedEmail, setHighlightedEmail] = useState<string | null>(null);
	const suggestionsQuery = useQuery(getWorkspaceInviteSuggestionsQueryOptions(workspaceId));
	const allSuggestions = suggestionsQuery.data ?? [];
	const visibleSuggestions = filterInviteSuggestions(allSuggestions, inputValue, draftEmails);
	const showSuggestions =
		isInputFocused && !areSuggestionsDismissed && visibleSuggestions.length > 0;
	const activeIndex = showSuggestions
		? visibleSuggestions.findIndex((suggestion) => suggestion.email === highlightedEmail)
		: -1;

	function highlightAt(list: readonly WorkspaceInviteSuggestion[], index: number) {
		setHighlightedEmail(list[index]?.email ?? null);
	}
	const hideSuggestionMutation = useMutation({
		mutationFn: hideInviteSuggestionFn,
		onMutate: async ({ data }) => {
			const queryKey = getWorkspaceInviteSuggestionsQueryKey(workspaceId);
			// A fetch already in flight would land after this and put the row back.
			await queryClient.cancelQueries({ queryKey });
			queryClient.setQueryData(queryKey, (current: WorkspaceInviteSuggestion[] | undefined) =>
				current?.filter((suggestion) => suggestion.email !== data.email),
			);
		},
		onError: () => toast.error("Could not remove suggestion"),
		// Success or failure, refetch so the list matches what was saved.
		onSettled: () =>
			queryClient.invalidateQueries({
				queryKey: getWorkspaceInviteSuggestionsQueryKey(workspaceId),
			}),
	});

	const createInvitesMutation = useMutation({
		mutationFn: createWorkspaceEmailInvitesFn,
		onSuccess: async (result) => {
			setDraftEmails([]);
			setInputValue("");
			setHighlightedEmail(null);

			await Promise.all([
				queryClient.invalidateQueries({
					queryKey: getWorkspaceEmailInvitesQueryKey(workspaceId),
				}),
				queryClient.invalidateQueries({
					queryKey: getWorkspaceInviteSuggestionsQueryKey(workspaceId),
				}),
			]);

			const { delivered, persisted, failedToSend, skipped } = result;

			if (delivered.length > 0) {
				toast.success(
					delivered.length === 1
						? "Invite email sent to 1 person"
						: `Invite emails sent to ${delivered.length} people`,
				);
			} else if (persisted.length > 0) {
				toast.message(
					persisted.length === 1
						? "Invite saved, but the email could not be sent"
						: `Invites saved, but emails could not be sent to ${persisted.length} people`,
				);
			}

			if (failedToSend.length > 0 && delivered.length > 0) {
				toast.error(
					failedToSend.length === 1
						? "Could not send email to 1 address"
						: `Could not send email to ${failedToSend.length} addresses`,
				);
			}

			if (skipped.length > 0) {
				const alreadyMembers = skipped.filter((entry) => entry.reason === "already_member").length;
				const invalid = skipped.filter((entry) => entry.reason === "invalid_email").length;

				if (alreadyMembers > 0) {
					toast.message(
						alreadyMembers === 1
							? "1 person is already a member"
							: `${alreadyMembers} people are already members`,
					);
				}

				if (invalid > 0) {
					toast.error(
						invalid === 1 ? "1 email address is invalid" : `${invalid} email addresses are invalid`,
					);
				}
			}
		},
		onError: () => toast.error("Could not save invites"),
	});

	function removeDraftEmail(email: string) {
		setDraftEmails((current) => current.filter((entry) => entry !== email));
	}

	function addDraftEmail(rawEmail: string, { showErrors = false }: { showErrors?: boolean } = {}) {
		const email = normalizeInviteEmail(rawEmail);

		if (!email) {
			return false;
		}

		if (!isValidInviteEmail(email)) {
			if (showErrors) {
				toast.error("Enter a valid email address");
			}
			return false;
		}

		if (draftEmails.includes(email)) {
			if (showErrors) {
				toast.message("That email is already in the list");
			}
			return false;
		}

		setDraftEmails((current) => [...current, email]);
		return true;
	}

	function pickSuggestion(suggestion: WorkspaceInviteSuggestion) {
		addDraftEmail(suggestion.email);
		setInputValue("");
		setHighlightedEmail(null);
		inputRef.current?.focus();
	}

	function hideSuggestion(suggestion: WorkspaceInviteSuggestion) {
		hideSuggestionMutation.mutate({ data: { email: suggestion.email } });
		// Re-pick the highlight from what remains, as if just typed, so Enter
		// can't fall through to the next person instead of the typed address.
		const remaining = visibleSuggestions.filter((entry) => entry.email !== suggestion.email);
		highlightAt(remaining, getDefaultHighlightIndex(inputValue, remaining));
	}

	function commitInputValue({ showErrors = false } = {}) {
		if (!inputValue.trim()) {
			return;
		}

		if (addDraftEmail(inputValue, { showErrors })) {
			setInputValue("");
		}
	}

	function collectEmailsToInvite() {
		const emails = [...draftEmails];
		const pendingEmail = normalizeInviteEmail(inputValue);

		if (pendingEmail && isValidInviteEmail(pendingEmail)) {
			if (!emails.includes(pendingEmail)) {
				emails.push(pendingEmail);
			}
		}

		return emails;
	}

	function handleInvite() {
		if (createInvitesMutation.isPending) {
			return;
		}

		const emails = collectEmailsToInvite();

		if (emails.length === 0) {
			toast.error("Add at least one email address");
			inputRef.current?.focus();
			return;
		}

		createInvitesMutation.mutate({
			data: {
				workspaceId,
				role: inviteRole,
				emails,
			},
		});
	}

	const hasInviteTarget =
		draftEmails.length > 0 || (inputValue.trim().length > 0 && isValidInviteEmail(inputValue));

	const showInviteControls = inputValue.length > 0 || draftEmails.length > 0;

	return (
		<div className="border-b">
			<div className="relative">
				<div className="flex h-10 items-center px-2 pr-32">
					<label
						htmlFor="workspace-share-email"
						className="flex min-w-0 flex-1 cursor-text items-center gap-1.5 overflow-x-auto"
					>
						{draftEmails.map((email) => (
							<Badge
								key={email}
								variant="secondary"
								className="max-w-full shrink-0 gap-1 rounded-md py-1 pr-1 pl-2"
							>
								<span className="truncate">{email}</span>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									className="size-5 shrink-0"
									aria-label={`Remove ${email}`}
									onClick={(event) => {
										event.preventDefault();
										removeDraftEmail(email);
									}}
								>
									<X />
								</Button>
							</Badge>
						))}
						<input
							ref={inputRef}
							id="workspace-share-email"
							type="email"
							role="combobox"
							autoComplete="off"
							aria-autocomplete="list"
							aria-expanded={showSuggestions}
							aria-controls={showSuggestions ? suggestionsListId : undefined}
							aria-describedby={showSuggestions ? `${suggestionsListId}-hint` : undefined}
							aria-activedescendant={
								activeIndex >= 0 ? `${suggestionsListId}-${activeIndex}` : undefined
							}
							value={inputValue}
							placeholder={draftEmails.length === 0 ? "Add people by email" : "Add another"}
							className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
							onChange={(event) => {
								const nextValue = event.target.value;
								setInputValue(nextValue);
								setAreSuggestionsDismissed(false);
								const nextVisible = filterInviteSuggestions(allSuggestions, nextValue, draftEmails);
								highlightAt(nextVisible, getDefaultHighlightIndex(nextValue, nextVisible));
							}}
							onFocus={() => setIsInputFocused(true)}
							onKeyDown={(event) => {
								const action = getInviteSuggestionKeyAction({
									key: event.key,
									shiftKey: event.shiftKey,
									isComposing: event.nativeEvent.isComposing,
									keyCode: event.nativeEvent.keyCode,
									isOpen: showSuggestions,
									activeIndex,
									count: visibleSuggestions.length,
								});

								switch (action.type) {
									case "composing":
										return;
									case "move":
										event.preventDefault();
										setAreSuggestionsDismissed(false);
										highlightAt(visibleSuggestions, action.index);
										return;
									case "dismiss":
										// Close the list, not the dialog.
										event.preventDefault();
										event.stopPropagation();
										setAreSuggestionsDismissed(true);
										return;
									case "pick": {
										const suggestion = visibleSuggestions[action.index];
										if (suggestion) {
											event.preventDefault();
											pickSuggestion(suggestion);
											return;
										}
										break;
									}
									case "hide": {
										const suggestion = visibleSuggestions[action.index];
										if (suggestion) {
											event.preventDefault();
											hideSuggestion(suggestion);
											return;
										}
										break;
									}
									case "default":
										break;
								}

								if (event.key === "Enter" || event.key === ",") {
									event.preventDefault();
									if (hasInviteTarget) {
										handleInvite();
										return;
									}

									commitInputValue({ showErrors: true });
									return;
								}

								if (
									event.key === "Backspace" &&
									inputValue.length === 0 &&
									draftEmails.length > 0
								) {
									setDraftEmails((current) => current.slice(0, -1));
								}
							}}
							onBlur={() => {
								setIsInputFocused(false);
								setHighlightedEmail(null);
								commitInputValue();
							}}
						/>
					</label>
				</div>

				<div
					className={cn(
						"absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1 transition-opacity duration-150",
						showInviteControls
							? "pointer-events-auto opacity-100"
							: "pointer-events-none opacity-0",
					)}
				>
					<WorkspaceShareRoleMenu
						onValueChange={setInviteRoleSelection}
						roles={grantableRoles}
						value={inviteRole}
					/>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						className="shrink-0 text-muted-foreground"
						aria-label="Send invite"
						disabled={!hasInviteTarget || createInvitesMutation.isPending}
						onClick={handleInvite}
					>
						{createInvitesMutation.isPending ? <Loader2 className="animate-spin" /> : <Send />}
					</Button>
				</div>
			</div>

			{showSuggestions ? (
				<p id={`${suggestionsListId}-hint`} className="sr-only">
					Use the arrow keys to choose, Enter to add, and Shift+Delete to stop suggesting someone.
				</p>
			) : null}
			{showSuggestions ? (
				<div
					id={suggestionsListId}
					role="listbox"
					aria-label="Past collaborators"
					className="space-y-0.5 border-t p-1"
				>
					{visibleSuggestions.map((suggestion, index) => (
						<WorkspaceShareSuggestionRow
							key={suggestion.email}
							id={`${suggestionsListId}-${index}`}
							isHighlighted={index === activeIndex}
							suggestion={suggestion}
							onHighlight={() => setHighlightedEmail(suggestion.email)}
							onHide={() => hideSuggestion(suggestion)}
							onPick={() => pickSuggestion(suggestion)}
						/>
					))}
				</div>
			) : null}
		</div>
	);
}

function WorkspaceShareSuggestionRow({
	id,
	isHighlighted,
	onHide,
	onHighlight,
	onPick,
	suggestion,
}: {
	id: string;
	isHighlighted: boolean;
	onHide: () => void;
	onHighlight: () => void;
	onPick: () => void;
	suggestion: WorkspaceInviteSuggestion;
}) {
	return (
		// Pointer-down is cancelled so the email field keeps focus, the same way
		// a native autocomplete list behaves; keyboard users pick from the field.
		<div
			id={id}
			role="option"
			aria-selected={isHighlighted}
			tabIndex={-1}
			className={cn(
				"group flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5",
				isHighlighted && "bg-muted/50",
			)}
			onMouseDown={(event) => event.preventDefault()}
			onMouseMove={onHighlight}
			onClick={onPick}
		>
			{suggestion.name ? (
				<Avatar size="sm">
					<AvatarImage src={suggestion.image ?? undefined} alt="" />
					<AvatarFallback className="text-xs">{getInitials(suggestion.name)}</AvatarFallback>
				</Avatar>
			) : (
				<div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
					<Mail className="size-4 text-muted-foreground" />
				</div>
			)}
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm">{suggestion.name ?? suggestion.email}</p>
				{suggestion.name ? (
					<p className="truncate text-muted-foreground text-xs">{suggestion.email}</p>
				) : null}
			</div>
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				tabIndex={-1}
				className={cn(
					"shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100",
					isHighlighted && "opacity-100",
				)}
				aria-label={`Stop suggesting ${suggestion.email}`}
				aria-keyshortcuts="Shift+Delete"
				title="Stop suggesting (Shift+Delete)"
				onClick={(event) => {
					event.stopPropagation();
					onHide();
				}}
			>
				<X />
			</Button>
		</div>
	);
}
