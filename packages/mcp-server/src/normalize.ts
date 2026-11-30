import { colorToHex, HEX_COLOR } from '@phosphor/core';

/**
 * Argument repair at the MCP / assistant boundary. Repairs ONLY unambiguous shapes:
 * numeric/boolean strings, null optionals, color names, JSON-in-a-string, a single enum
 * value where an array is expected, and patch fields sent flat beside `patch`.
 * Anything else is left alone so Zod validation reports it with an example call.
 */
export interface Repair {
  readonly path: string;
  readonly from: unknown;
  readonly to: unknown;
}

type JsonSchema = {
  type?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  pattern?: string;
};

const NUMERIC = /^\s*-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const join = (base: string, key: string): string => (base ? `${base}.${key}` : key);

function tryParseJsonObject(s: string): Record<string, unknown> | null {
  const t = s.trim();
  if (!t.startsWith('{')) return null;
  try {
    const v: unknown = JSON.parse(t);
    return isPlainObject(v) ? v : null;
  } catch {
    return null;
  }
}

function repairScalar(value: unknown, schema: JsonSchema, path: string, repairs: Repair[]): unknown {
  const t = schema.type;
  if ((t === 'number' || t === 'integer') && typeof value === 'string' && NUMERIC.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n) && (t === 'number' || Number.isInteger(n))) {
      repairs.push({ path, from: value, to: n });
      return n;
    }
  }
  if (t === 'boolean' && (value === 'true' || value === 'false')) {
    repairs.push({ path, from: value, to: value === 'true' });
    return value === 'true';
  }
  if (t === 'string' && schema.pattern === HEX_COLOR.source && typeof value === 'string' && !HEX_COLOR.test(value)) {
    const hex = colorToHex(value);
    if (hex) {
      repairs.push({ path, from: value, to: hex });
      return hex;
    }
  }
  if (t === 'array' && !Array.isArray(value) && schema.items?.enum?.includes(value)) {
    repairs.push({ path, from: value, to: [value] });
    return [value];
  }
  return value;
}

function walk(value: unknown, schema: JsonSchema, path: string, repairs: Repair[]): unknown {
  if (schema.type === 'object' && typeof value === 'string') {
    const parsed = tryParseJsonObject(value);
    if (parsed) {
      repairs.push({ path: path || '(root)', from: value, to: parsed });
      value = parsed;
    }
  }
  if (schema.type === 'object' && isPlainObject(value) && schema.properties) {
    const props = schema.properties;
    const required = new Set(schema.required ?? []);
    const out: Record<string, unknown> = {};
    const patchSchema = props.patch?.type === 'object' ? props.patch : undefined;
    let hoisted: Record<string, unknown> | null = null;
    for (const [key, v] of Object.entries(value)) {
      if (v === null && key in props && !required.has(key)) {
        repairs.push({ path: join(path, key), from: null, to: undefined });
        continue;
      }
      if (!(key in props) && patchSchema?.properties && key in patchSchema.properties) {
        hoisted ??= {};
        hoisted[key] = v;
        repairs.push({ path: `${join(path, key)}→patch`, from: v, to: undefined });
        continue;
      }
      out[key] = v;
    }
    if (hoisted && out.patch === undefined) out.patch = hoisted;
    else if (hoisted && isPlainObject(out.patch)) out.patch = { ...hoisted, ...out.patch };
    for (const [key, v] of Object.entries(out)) {
      const sub = props[key];
      if (sub) out[key] = walk(v, sub, join(path, key), repairs);
    }
    return out;
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    return value.map((v, i) => walk(v, schema.items!, `${path}[${i}]`, repairs));
  }
  return repairScalar(value, schema, path, repairs);
}

export function normalizeArgs(args: unknown, inputSchema: Record<string, unknown>): { args: unknown; repairs: Repair[] } {
  const repairs: Repair[] = [];
  const out = walk(args ?? {}, inputSchema as JsonSchema, '', repairs);
  return { args: out, repairs };
}
