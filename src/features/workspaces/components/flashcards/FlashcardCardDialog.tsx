import { type FormEvent, useId } from "react";

import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";

const maxSideLength = 4_000;
// The fields grow with their text; capping them keeps the footer on screen.
const sideFieldClassName = "max-h-[30dvh] overflow-y-auto";

/** One side as the dialog shows it; `plain` is false when it carries formatting. */
export interface FlashcardSideDraft {
	plain: boolean;
	text: string;
}

export type FlashcardCardDialogTarget =
	| { kind: "add" }
	| { back: FlashcardSideDraft; cardNumber: number; front: FlashcardSideDraft; kind: "edit" };

/** Collects the front and back of a card a person adds or edits by hand. */
export function FlashcardCardDialog({
	pending,
	target,
	onClose,
	onSubmit,
}: {
	pending: boolean;
	target: FlashcardCardDialogTarget | null;
	onClose: () => void;
	onSubmit: (card: { back: string; front: string }) => void | Promise<void>;
}) {
	const frontId = useId();
	const backId = useId();
	const editing = target?.kind === "edit" ? target : null;

	return (
		<Dialog
			open={target !== null}
			onOpenChange={(open) => {
				if (!open && !pending) onClose();
			}}
		>
			{target ? (
				<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
					<form
						className="grid gap-6"
						onSubmit={(event) => {
							event.preventDefault();
							const form = event.currentTarget;
							const formData = new FormData(form);
							const front = readSide(formData, "front");
							const back = readSide(formData, "back");
							// `required` accepts whitespace; flag a side that trims to nothing the
							// same way, on the field itself.
							for (const [name, value] of [
								["front", front],
								["back", back],
							] as const) {
								const field = form.elements.namedItem(name);
								if (field instanceof HTMLTextAreaElement) {
									field.setCustomValidity(value ? "" : "Write something on this side.");
								}
							}
							if (!form.reportValidity()) return;
							void onSubmit({ back, front });
						}}
					>
						<DialogHeader>
							<DialogTitle>
								{editing ? `Edit card ${editing.cardNumber}` : "Add a card"}
							</DialogTitle>
							<DialogDescription>
								{editing
									? "Changes apply for everyone who studies this set."
									: "It goes at the end of this set."}
							</DialogDescription>
						</DialogHeader>
						<FieldGroup>
							<Field>
								<FieldLabel htmlFor={frontId}>Front</FieldLabel>
								<Textarea
									id={frontId}
									name="front"
									rows={3}
									required
									autoFocus
									maxLength={maxSideLength}
									className={sideFieldClassName}
									disabled={pending}
									onInput={clearCustomValidity}
									defaultValue={editing?.front.text}
									placeholder="Question or term"
								/>
								<FormattingNotice side={editing?.front} />
							</Field>
							<Field>
								<FieldLabel htmlFor={backId}>Back</FieldLabel>
								<Textarea
									id={backId}
									name="back"
									rows={4}
									required
									maxLength={maxSideLength}
									className={sideFieldClassName}
									disabled={pending}
									onInput={clearCustomValidity}
									defaultValue={editing?.back.text}
									placeholder="Answer or definition"
								/>
								<FormattingNotice side={editing?.back} />
							</Field>
						</FieldGroup>
						<DialogFooter>
							<Button type="button" variant="outline" disabled={pending} onClick={onClose}>
								Cancel
							</Button>
							<Button type="submit" disabled={pending}>
								{pending ? <Spinner /> : null}
								{editing ? "Save card" : "Add card"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			) : null}
		</Dialog>
	);
}

function FormattingNotice({ side }: { side: FlashcardSideDraft | undefined }) {
	if (!side || side.plain) return null;
	return (
		<FieldDescription>
			This side has formatting such as bold, lists, or math. It becomes plain text if you change it.
		</FieldDescription>
	);
}

function clearCustomValidity(event: FormEvent<HTMLTextAreaElement>) {
	event.currentTarget.setCustomValidity("");
}

function readSide(formData: FormData, name: "back" | "front") {
	const value = formData.get(name);
	// Form data may carry a textarea's line breaks as CRLF; compare edits in LF.
	return typeof value === "string" ? value.replaceAll("\r\n", "\n").trim() : "";
}
