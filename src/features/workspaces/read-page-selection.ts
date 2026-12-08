export interface WorkspaceReadPages {
	requested: string;
	returned: number[];
	total: number;
}

export const maxWorkspacePageReadCount = 20;

/** A rejected page or entry selection. The message tells the model the valid
 * range, so its retry can be right instead of another guess. */
export class WorkspacePageSelectionError extends Error {
	constructor(
		readonly code: "page_range_out_of_range" | "page_selection_too_large",
		message: string,
	) {
		super(message);
		this.name = "WorkspacePageSelectionError";
	}
}

export function parseWorkspacePageRange(value: string, totalPages: number) {
	const validRange =
		totalPages === 0
			? "There is nothing to select: the item has none."
			: `Valid numbers are 1-${totalPages}, up to ${maxWorkspacePageReadCount} per read.`;
	const outOfRange = () =>
		new WorkspacePageSelectionError(
			"page_range_out_of_range",
			`"${value}" is out of range. ${validRange}`,
		);
	const selected = new Set<number>();
	const parts = value.split(",");

	for (const rawPart of parts) {
		const part = rawPart.trim();

		if (!part) {
			continue;
		}

		const rangeMatch = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);

		if (!rangeMatch) {
			throw outOfRange();
		}

		const start = Number(rangeMatch[1]);
		const end = Number(rangeMatch[2] ?? rangeMatch[1]);

		if (start < 1 || end < start || end > totalPages) {
			throw outOfRange();
		}

		for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
			selected.add(pageNumber);

			if (selected.size > maxWorkspacePageReadCount) {
				throw new WorkspacePageSelectionError(
					"page_selection_too_large",
					`"${value}" selects more than ${maxWorkspacePageReadCount}. ${validRange}`,
				);
			}
		}
	}

	if (selected.size === 0) {
		throw outOfRange();
	}

	return Array.from(selected).sort((left, right) => left - right);
}
