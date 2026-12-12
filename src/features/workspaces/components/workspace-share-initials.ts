export function getInitials(name: string) {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	const first = parts[0]?.[0] ?? "";
	const second = parts[1]?.[0] ?? "";
	const fallback = name.trim()[0] ?? "?";

	return `${first}${second}`.toUpperCase() || fallback.toUpperCase();
}
