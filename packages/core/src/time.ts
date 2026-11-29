// `performance` exists in browsers, workers and Node, but core compiles without DOM libs.
declare const performance: { now(): number } | undefined;

/** Monotonic milliseconds. */
export const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
