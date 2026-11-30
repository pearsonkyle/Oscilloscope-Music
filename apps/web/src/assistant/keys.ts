/**
 * User-supplied credentials live ONLY in this browser's localStorage under
 * `phosphor.keys.<provider>`. They are sent only to the endpoint the user configured,
 * directly from the browser — never to any PHOSPHOR server.
 */
export const KEY_PREFIX = 'phosphor.keys.';
const PROVIDER = /^[a-z0-9_-]{1,32}$/;

export interface KeyStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const storage = (): KeyStorage | null => (typeof localStorage === 'undefined' ? null : localStorage);

const keyName = (provider: string): string => {
  if (!PROVIDER.test(provider)) throw new Error(`invalid provider id "${provider}"`);
  return KEY_PREFIX + provider;
};

export function getKey(provider: string, s: KeyStorage | null = storage()): string | null {
  return s?.getItem(keyName(provider)) ?? null;
}

export function setKey(provider: string, value: string, s: KeyStorage | null = storage()): void {
  const v = value.trim();
  if (v.length > 512) throw new Error('key too long');
  if (v) s?.setItem(keyName(provider), v);
  else s?.removeItem(keyName(provider));
}

/** Non-secret assistant settings (endpoint, model) under phosphor.settings.assistant. */
export interface AssistantSettings {
  endpoint: string;
  model: string;
}
const SETTINGS = 'phosphor.settings.assistant';
export const DEFAULT_SETTINGS: AssistantSettings = { endpoint: 'http://localhost:1234/v1', model: 'local-model' };

export function loadSettings(s: KeyStorage | null = storage()): AssistantSettings {
  try {
    const raw = s?.getItem(SETTINGS);
    const parsed = raw ? (JSON.parse(raw) as Partial<AssistantSettings>) : {};
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(v: AssistantSettings, s: KeyStorage | null = storage()): void {
  validateEndpoint(v.endpoint);
  s?.setItem(SETTINGS, JSON.stringify({ endpoint: v.endpoint.trim(), model: v.model.trim().slice(0, 128) }));
}

/** LLM endpoints must be https, or http on localhost (LM Studio, Ollama, llama.cpp). */
export function validateEndpoint(endpoint: string): URL {
  let u: URL;
  try {
    u = new URL(endpoint.trim());
  } catch {
    throw new Error(`not a URL: "${endpoint}"`);
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return u;
  throw new Error(`endpoint must be https:// or http://localhost, received ${u.protocol}//${u.host}`);
}
