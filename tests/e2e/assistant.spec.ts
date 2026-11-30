import { open } from './open';
import { expect, test } from '@playwright/test';

test('assistant runs a tool via an OpenAI-compatible endpoint, sanitises output, and undo works', async ({ page, context }) => {
  const seen: { url: string; auth: string | null }[] = [];
  let step = 0;
  // context.route also catches requests re-issued by the COI service worker on static hosts.
  await context.route('http://localhost:1234/v1/chat/completions', async (route) => {
    seen.push({ url: route.request().url(), auth: route.request().headers()['authorization'] ?? null });
    const body =
      step++ === 0
        ? { choices: [{ message: { content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'layer_update', arguments: '{"layerId":"layer_bass","color":"magenta"}' } }] } }] }
        : { choices: [{ message: { content: 'Bass is **magenta** now. <img src=x onerror="window.__xss=1"><script>window.__xss=2</script>' } }] };
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  });
  await open(page, 'layers');
  await page.getByTestId('assistant-toggle').click();
  await page.getByRole('button', { name: '⚙' }).click();
  await page.getByPlaceholder('optional for local servers').fill('sk-local-test');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('phosphor.keys.openai'))).toBe('sk-local-test');

  await page.getByLabel('Message').fill('make the bass magenta');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('assistant-messages')).toContainText('Bass is magenta now');
  await page.getByTestId('layer-layer_bass').click();
  await expect(page.getByTestId('color-value')).toHaveText('#ff00ff');

  // Sanitised: no script ran, no event handler survived.
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(await page.locator('.assistant .md [onerror], .assistant .md script').count()).toBe(0);

  // Key only went to the configured endpoint.
  expect(seen.every((s) => s.url.startsWith('http://localhost:1234/') && s.auth === 'Bearer sk-local-test')).toBe(true);

  // Tool card shows the call (with arg repair) and can undo it.
  const card = page.getByTestId('toolcard').first();
  await expect(card).toContainText('layer_update');
  await expect(card).toContainText('repaired');
  await card.getByTestId('toolcard-undo').click();
  await expect(page.getByTestId('color-value')).toHaveText('#00d8ff');
});

test('Claude adapter: the key goes only to api.anthropic.com, tools run, the story is written', async ({ page, context }) => {
  const seen: { url: string; key: string | null; body: { model: string; messages: { role: string; content: unknown }[] } }[] = [];
  const others: string[] = [];
  let step = 0;
  page.on('request', async (r) => {
    const h = JSON.stringify(await r.allHeaders().catch(() => r.headers()));
    if (!r.url().startsWith('https://api.anthropic.com/') && (h.includes('sk-ant-test') || (r.postData() ?? '').includes('sk-ant-test'))) others.push(r.url());
  });
  await context.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST' } });
    const h = await req.allHeaders();
    // SDK 1.x sends the key as a bearer token.
    seen.push({ url: req.url(), key: (h['authorization'] ?? '').replace(/^Bearer /, '') || (h['x-api-key'] ?? null), body: JSON.parse(req.postData() ?? '{}') });
    const content =
      step++ === 0
        ? [{ type: 'tool_use', id: 'tu1', name: 'story_template', input: {} }]
        : [{ type: 'text', text: 'Your story has six sections.' }];
    const body = { id: `msg_${step}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: step === 1 ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  });
  await open(page, 'story');
  await page.getByTestId('assistant-toggle').click();
  await page.getByRole('button', { name: '⚙' }).click();
  await page.getByTestId('provider-select').selectOption('anthropic');
  await page.getByPlaceholder('sk-ant-…').fill('sk-ant-test');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('phosphor.keys.anthropic'))).toBe('sk-ant-test');

  await page.getByLabel('Message').fill('write a story about a lone signal');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('assistant-messages')).toContainText('Your story has six sections.');
  await expect(page.getByTestId('story-strip').getByRole('option')).toHaveCount(6);

  expect(seen).toHaveLength(2);
  expect(seen.every((s) => s.url.startsWith('https://api.anthropic.com/v1/messages') && s.key === 'sk-ant-test')).toBe(true);
  expect(seen[0]!.body.model).toBe('claude-opus-5-5');
  // The tool result went back in the second request.
  expect(JSON.stringify(seen[1]!.body.messages.at(-1))).toContain('tool_result');
  expect(others).toEqual([]);
});
