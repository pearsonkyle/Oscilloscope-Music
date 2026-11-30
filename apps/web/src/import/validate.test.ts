import { describe, expect, it } from 'vitest';
import { cleanTrackName, MAX_BYTES, MAX_SECONDS, validateAudioFile, validateDuration } from './validate';

describe('audio file validation', () => {
  it('accepts common audio types by MIME or extension', () => {
    expect(validateAudioFile({ name: 'a.mp3', type: 'audio/mpeg', size: 5e6 })).toBeNull();
    expect(validateAudioFile({ name: 'a.wav', type: '', size: 5e6 })).toBeNull();
    expect(validateAudioFile({ name: 'A.FLAC', type: 'audio/flac', size: 5e6 })).toBeNull();
    expect(validateAudioFile({ name: 'a.m4a', type: 'audio/mp4', size: 5e6 })).toBeNull();
  });
  it('rejects non-audio, empty and oversized files with a clear reason', () => {
    expect(validateAudioFile({ name: 'a.exe', type: 'application/octet-stream', size: 10 })).toMatch(/audio file/);
    expect(validateAudioFile({ name: 'a.html', type: 'text/html', size: 10 })).toMatch(/audio file/);
    expect(validateAudioFile({ name: 'a.mp3', type: 'audio/mpeg', size: 0 })).toMatch(/empty/);
    expect(validateAudioFile({ name: 'a.wav', type: 'audio/wav', size: MAX_BYTES + 1 })).toMatch(/too large/);
  });
  it('limits duration', () => {
    expect(validateDuration(200)).toBeNull();
    expect(validateDuration(0.2)).toMatch(/too short/);
    expect(validateDuration(MAX_SECONDS + 1)).toMatch(/too long/);
    expect(validateDuration(NaN)).toMatch(/too short/);
  });
  it('makes a safe display name from a file name', () => {
    expect(cleanTrackName('My Song (final).mp3')).toBe('My Song (final)');
    expect(cleanTrackName('<img src=x onerror=1>.wav')).toBe('img src=x onerror=1');
    expect(cleanTrackName('.mp3')).toBe('Imported track');
    expect(cleanTrackName('x'.repeat(200) + '.wav').length).toBe(80);
  });
});
