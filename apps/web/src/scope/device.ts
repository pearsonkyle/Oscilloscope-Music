import { detectTier, parseTier, type DeviceSignals, type Tier } from '@phosphor/engine';

/** Read device hints from the browser for the starting render tier. */
export function deviceSignals(): DeviceSignals {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    hardwareConcurrency: nav.hardwareConcurrency || undefined,
    deviceMemory: nav.deviceMemory,
    coarsePointer: matchMedia('(pointer: coarse)').matches,
    screenWidth: screen.width,
    saveData: nav.connection?.saveData === true,
  };
}

/** ?quality=low|medium|high forces a tier and locks the governor. */
export function initialTier(): { tier: Tier; locked: boolean } {
  const forced = parseTier(new URLSearchParams(location.search).get('quality'));
  return forced ? { tier: forced, locked: true } : { tier: detectTier(deviceSignals()), locked: false };
}

export const isNarrow = (): boolean => matchMedia('(max-width: 900px)').matches;
