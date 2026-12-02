/**
 * Devtools options shared by every store. Left unannotated on purpose:
 * zustand's `devtools()` infers the store type from these options too, so a
 * `DevtoolsOptions` return type would widen the store state to
 * `Record<string, unknown>`.
 */
export function zustandDevtoolsOptions(name: string) {
	return {
		name,
		enabled: import.meta.env.DEV,
	};
}
