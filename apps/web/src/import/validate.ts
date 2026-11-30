/** Input checks for imported audio. Pure, so they are unit tested. */
export const MAX_BYTES = 200 * 1024 * 1024;
export const MAX_SECONDS = 15 * 60;
const EXTENSIONS = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|aiff?|webm)$/i;

export interface FileInfo {
  readonly name: string;
  readonly type: string;
  readonly size: number;
}

/** Returns a reason the file can't be used, or null when it is fine. */
export function validateAudioFile(f: FileInfo): string | null {
  const isAudio = f.type.startsWith('audio/') || (f.type === '' && EXTENSIONS.test(f.name)) || (f.type === 'video/webm' && EXTENSIONS.test(f.name));
  if (!isAudio) return 'That is not an audio file. Use MP3, WAV, FLAC, OGG, M4A or AIFF.';
  if (f.size === 0) return 'That file is empty.';
  if (f.size > MAX_BYTES) return `That file is too large (${Math.round(f.size / 1e6)} MB). The limit is ${Math.round(MAX_BYTES / 1e6)} MB.`;
  return null;
}

export function validateDuration(seconds: number): string | null {
  if (!(seconds >= 1)) return 'That track is too short (under 1 second).';
  if (seconds > MAX_SECONDS) return `That track is too long (${Math.round(seconds / 60)} min). The limit is ${MAX_SECONDS / 60} minutes.`;
  return null;
}

/** Display name from a file name: no extension, no angle brackets or control characters, max 80. */
export function cleanTrackName(fileName: string): string {
  const base = fileName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 80);
  return base || 'Imported track';
}
