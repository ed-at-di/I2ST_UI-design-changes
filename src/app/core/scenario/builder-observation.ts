/** Optional local observer; never controls authoring or exposes receipt signatures. */
export function observeBuilderOperation(detail: Record<string, unknown>): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('builder-operation', { detail }));
  } catch { /* Observation cannot change the accepted application state. */ }
}
