import { z } from 'zod';

/** Version of the tab <-> local MCP bridge wire protocol (semver). */
export const BRIDGE_PROTOCOL = '0.2.0';
export const DEFAULT_BRIDGE_PORT = 8787;

/** Pairing tokens: 3 groups of 4 from an unambiguous alphabet, e.g. "K7QH-M2XP-9RTA". */
export const PAIRING_TOKEN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Make a pairing token from a CSPRNG fill function (crypto.getRandomValues). */
export function makePairingToken(fill: (a: Uint8Array<ArrayBuffer>) => unknown): string {
  const bytes = new Uint8Array(12);
  fill(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]!).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** Tab -> server */
export const TabMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string().regex(PAIRING_TOKEN), protocol: z.string(), app: z.string().max(64) }),
  z.object({
    type: z.literal('result'),
    id: z.number().int(),
    ok: z.boolean(),
    output: z
      .object({
        result: z.unknown(),
        summary: z.string(),
        historyId: z.number().optional(),
        image: z.object({ mime: z.literal('image/png'), base64: z.string().max(4_000_000), width: z.number().int(), height: z.number().int() }).optional(),
      })
      .optional(),
    error: z.record(z.string(), z.unknown()).optional(),
  }),
]);
export type TabMessage = z.infer<typeof TabMessage>;

/** Server -> tab */
export const ServerMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('paired') }),
  z.object({ type: z.literal('call'), id: z.number().int(), name: z.string(), args: z.unknown() }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;
