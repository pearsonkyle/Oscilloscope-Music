import { describe, expect, it } from 'vitest';
import { BASE_SYSTEM, systemPrompt } from './prompt';

describe('assistant system prompt', () => {
  it('adds Story guidance only on the Story page and names the story tools', () => {
    expect(systemPrompt('stems')).toBe(BASE_SYSTEM);
    const s = systemPrompt('story');
    expect(s.startsWith(BASE_SYSTEM)).toBe(true);
    for (const t of ['story_detect_sections', 'story_template', 'story_set_bible', 'story_update_section']) expect(s).toContain(t);
  });
  it('tells the Layers page to match looks and check them with a still', () => {
    const s = systemPrompt('layers');
    expect(s.startsWith(BASE_SYSTEM)).toBe(true);
    for (const t of ['visual_match', 'scope_still']) expect(s).toContain(t);
  });
});
