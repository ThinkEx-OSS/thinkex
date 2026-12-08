import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
	CircleArrowUp,
	Laptop,
	LogOut,
	MessageSquarePlus,
	RefreshCw,
	Moon,
	Settings,
	Sun,
	SunMoon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import FeedbackDialog from "#/components/FeedbackDialog";
import { type Theme, useTheme } from "#/components/theme-provider";
import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { Button } from "#/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Skeleton } from "#/components/ui/skeleton";
import { ProCrown } from "#/features/account/components/ProCrown";
import { useBillingState } from "#/features/account/use-billing-state";
import { showUpgradeDialog } from "#/features/account/upgrade-navigation";
import { getErrorMessage } from "#/lib/error-message";
import { signOutCurrentUser, switchGoogleAccount } from "#/lib/auth-sign-out";
import { isPostHogFeedbackEnabled } from "#/integrations/posthog/config";
import { getAuthSessionQueryOptions } from "#/lib/session-query";

const userMenuTriggerClassName =
	"size-10 rounded-full p-0 hover:bg-muted focus-visible:ring-2 active:not-aria-[haspopup]:translate-y-0 sm:size-8 dark:hover:bg-input/50";

const themeOptions = [
	{
		value: "light",
		label: "Light",
		icon: Sun,
	},
	{
		value: "dark",
		label: "Dark",
		icon: Moon,
	},
	{
		value: "system",
		label: "System",
		icon: Laptop,
	},
] as const;

export default function UserProfileDropdown() {
	const navigate = useNavigate();
	const router = useRouter();
	const queryClient = useQueryClient();
	const { theme, setTheme } = useTheme();
	const { data: session, isPending } = useQuery(getAuthSessionQueryOptions());
	const { isPending: isBillingPending, isPro } = useBillingState();
	const [feedbackOpen, setFeedbackOpen] = useState(false);

	const handleSignOut = async () => {
		try {
			await signOutCurrentUser({
				queryClient,
				router,
				navigate,
			});
		} catch (error) {
			toast.error(getErrorMessage(error, "Unable to sign out right now."));
		}
	};

	if (isPending) {
		return <Skeleton className="size-10 shrink-0 rounded-full sm:size-8" />;
	}

	if (session?.user) {
		const displayName = session.user.name || session.user.email || "User";

		return (
			<>
				<DropdownMenu>
					<DropdownMenuTrigger
						render={
							<Button
								variant="ghost"
								size="icon-sm"
								className={userMenuTriggerClassName}
								aria-label="Open account menu"
							/>
						}
					>
						<ProCrown isPro={isPro}>
							<Avatar className="size-9 sm:size-7">
								<AvatarImage src={session.user.image ?? undefined} alt="" />
								<AvatarFallback>{displayName.charAt(0).toUpperCase()}</AvatarFallback>
							</Avatar>
						</ProCrown>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-64">
						<DropdownMenuGroup>
							<DropdownMenuLabel>
								<div className="space-y-1">
									<p className="text-sm font-medium text-foreground">{displayName}</p>
									<p className="text-xs font-normal text-muted-foreground">{session.user.email}</p>
								</div>
							</DropdownMenuLabel>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger>
									<SunMoon className="size-4" />
									Theme
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent>
									<DropdownMenuRadioGroup
										value={theme}
										onValueChange={(value) => setTheme(value as Theme)}
									>
										{themeOptions.map(({ value, label, icon: Icon }) => (
											<DropdownMenuRadioItem key={value} value={value}>
												<Icon className="size-4" />
												{label}
											</DropdownMenuRadioItem>
										))}
									</DropdownMenuRadioGroup>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
							{isPostHogFeedbackEnabled ? (
								<DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
									<MessageSquarePlus className="size-4" />
									Feedback
								</DropdownMenuItem>
							) : null}
							{!isBillingPending && !isPro ? (
								<DropdownMenuItem
									onClick={() => {
										void navigate({ replace: true, search: showUpgradeDialog, to: "." });
									}}
								>
									<CircleArrowUp className="size-4" />
									Upgrade
								</DropdownMenuItem>
							) : null}
							<DropdownMenuItem
								onClick={() => {
									// Stay on the current route: settings is a dialog now, and
									// navigating to /settings would bounce the user out of
									// whatever workspace they were in.
									void navigate({
										replace: true,
										search: (previous: Record<string, unknown>) => ({
											...previous,
											settings: "account" as const,
										}),
										to: ".",
									});
								}}
							>
								<Settings className="size-4" />
								Settings
							</DropdownMenuItem>
							<DropdownMenuItem
								onClick={() => {
									void switchGoogleAccount(
										queryClient,
										window.location.pathname + window.location.search,
									).catch((error: unknown) => {
										toast.error(getErrorMessage(error, "Unable to switch accounts right now."));
									});
								}}
							>
								<RefreshCw className="size-4" />
								Switch account
							</DropdownMenuItem>
							<DropdownMenuItem
								variant="destructive"
								onClick={() => {
									void handleSignOut();
								}}
							>
								<LogOut className="size-4" />
								Sign out
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</DropdownMenuContent>
				</DropdownMenu>
				<FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
			</>
		);
	}

	return (
		<Button nativeButton={false} render={<Link to="/login" />} variant="outline">
			Sign in
		</Button>
	);
}
