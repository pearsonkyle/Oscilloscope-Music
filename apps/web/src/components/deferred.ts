import { useEffect, useState, type ComponentType } from 'react';

/**
 * Load a component on demand and mount it with a plain state update.
 *
 * React.lazy re-renders a resolved boundary on a retry lane, which React time-slices.
 * While the scope keeps the main thread busy (software GL, slow phones) those slices
 * starve and the panel took 10–20 s to appear. A state update renders in one go.
 */
export function useDeferred<P>(load: () => Promise<ComponentType<P>>, enabled: boolean): ComponentType<P> | null {
  const [comp, setComp] = useState<{ c: ComponentType<P> } | null>(null);
  useEffect(() => {
    if (!enabled || comp) return;
    let live = true;
    load().then((c) => live && setComp({ c }), (e: unknown) => console.error('[phosphor] chunk load failed', e));
    return () => {
      live = false;
    };
  }, [enabled, comp, load]);
  return comp?.c ?? null;
}
