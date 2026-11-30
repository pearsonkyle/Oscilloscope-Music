import { open } from './open';
import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

test('MCP client (as Claude Code would) pairs with the open tab and changes a layer color live; undoable in the UI', async ({ page }) => {
  const client = new Client({ name: 'e2e-agent', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', path.join(root, 'packages/mcp-server/src/bin.ts'), '--port', '8787'],
      cwd: path.join(root, 'packages/mcp-server'),
      stderr: 'ignore',
    }),
  );
  try {
    await open(page, 'layers');
    await page.getByTestId('assistant-toggle').click();
    await page.getByTestId('bridge-connect').click();
    const token = (await page.getByTestId('bridge-token').textContent())!.trim();
    expect(token).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const pair = await client.callTool({ name: 'bridge_pair', arguments: { token } });
    expect(pair.isError).toBeFalsy();
    await expect(page.getByTestId('bridge-state')).toHaveText('paired');

    const r = await client.callTool({ name: 'layer_update', arguments: { layerId: 'layer_bass', patch: { color: 'orange' } } });
    expect(r.isError).toBeFalsy();
    await page.getByTestId('layer-layer_bass').click();
    await expect(page.getByTestId('color-value')).toHaveText('#ffa500');

    const state = await client.callTool({ name: 'project_get_state', arguments: { include: ['layers'] } });
    expect(JSON.stringify(state.content)).toContain('#ffa500');

    await page.getByTestId('toolcard-undo').first().click();
    await expect(page.getByTestId('color-value')).toHaveText('#00d8ff');

    // Token is one-time.
    const again = await client.callTool({ name: 'bridge_pair', arguments: { token } });
    expect(again.isError).toBe(true);
  } finally {
    await client.close();
  }
});
