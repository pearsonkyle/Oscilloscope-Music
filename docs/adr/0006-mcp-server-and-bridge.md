# 0006. MCP server, argument repair and the tab bridge

- Status: accepted
- Date: 2026-11-29

## Decision
- `packages/mcp-server` uses the SDK's low-level `Server` with `tools/list` and `tools/call` handlers fed by the core registry's JSON Schemas. `McpServer.registerTool` would Zod-validate before our handler runs, which would make `normalize.ts` unreachable.
- `normalize.ts` repairs only unambiguous shapes: numeric and boolean strings, null optionals, color names and short or uppercase hex, JSON-in-a-string, a single enum value where an array is expected, and patch fields sent flat beside `patch`. Everything else goes to Zod, which reports `received` / `expected` / `example`.
- Bridge: a `ws` server bound to 127.0.0.1 (default port 8787) that accepts only localhost browser origins (or `--allow-origin`). The tab shows a one-time token (CSPRNG, 12 chars), and nothing is relayed until the agent calls `bridge_pair` with it. Tabs can only answer calls. There is no code-execution tool. When no tab is paired, tools run headless on an in-memory project through the same command bus.
- Relayed calls run through the tab's `callTool()`, so they land on the undo stack and show as ToolCallCards with Undo.
- Streamable HTTP transport is deferred to Phase 2. Phase 0 is stdio only.

## Consequences
- The token is shown in the tab and typed or pasted to the agent. This improves on blender-mcp's unauthenticated socket.
- Tool schema version `0.1.0` appears in every tool description.
