# Driving PHOSPHOR from an agent (MCP)

Every surface (UI buttons, the in-page assistant, WebMCP and this server) calls the same tool registry in `packages/core/src/tools`. Mutations go through the command bus, so they are undoable in the UI.

## Tools (schema v0.6.0)

| Tool | Args | Undoable |
|---|---|---|
| `project_get_state` | `include?: ("layers"\|"story"\|"stems")[]` | – |
| `layer_add` | `type`, `stemId?`, `color?`, `name?` | ✓ |
| `layer_update` | `layerId`, `patch{color,intensity,persistence,glow,freqHz,freqLock,visible,name,shape,seq,synth(partial),picture(partial)}` | ✓ |
| `preset_list` | – | – |
| `preset_load` | `presetId` (see `preset_list`) | ✓ |
| `project_set_tempo` | `bpm`, `name?` | ✓ |
| `scope_set_signal` | `mode`: `studio` (default; full mix, layered picture) \| `scope` (one X/Y signal draws every layer and is the sound; the WAV draws the scene on a real scope) | ✓ |
| `scope_still` | `atSec?` (0.5), `windowMs?` (100), `size?` (384), `color?` (`layers`\|`mono`), `layerId?` (one layer alone). Returns a PNG image (XY picture above the L/R waveforms) and metrics | – |
| `video_set` | any of `format` (`portrait_9x16`\|`feed_4x5`\|`square_1x1`\|`landscape_16x9`), `resolution` (720\|1080), `fps` (30\|60), `durationSec`, `title`, `artist`, `overlays{title,legend,noteRoll,spectrum,progress}` | ✓ |
| `bridge_status` | – | – |
| `bridge_pair` | `token` | – |

Rendering the video is a button on the Export page (it encodes in the browser); agents set it up with `video_set`.

`scope_still` is how an agent looks at its work: change a layer, take a still, read `metrics` (`peak`, `dcX/dcY`, `bbox`, `coverage`, `clipped`, `layerShare`, `refreshHz`, `jumpShare`, `idle`) and the image, adjust. It works headless and in a paired tab.

Errors are JSON with `error`, `received`, `expected` and `example` (a call that works).

## Claude Code / Claude Desktop

The repo ships `.mcp.json`. Open the repo in Claude Code and approve the `phosphor` server, or add it by hand:

```bash
claude mcp add phosphor -- node --import tsx /ABS/PATH/oscilloscope-music/packages/mcp-server/src/bin.ts
```

Flags: `--port 8787` (bridge port, 0 = random), `--no-bridge` (headless only), `--allow-origin https://your.host`. The repo's `.mcp.json` already allows `https://pearsonkyle.github.io`, so the hosted site can pair too. Chrome may ask the hosted page for permission to reach local network devices (127.0.0.1); allow it.

## Live control of an open tab

1. Start the app (`pnpm dev`) and open http://localhost:5173.
2. In the Assistant panel, click **Connect agent**. The tab connects to `ws://127.0.0.1:8787` and shows a token such as `K7QH-M2XP-9RTA`.
3. Tell the agent: "pair with PHOSPHOR token K7QH-M2XP-9RTA". It calls `bridge_pair`.
4. Tool calls now run in the tab, appear as cards in the Assistant panel with **Undo**, and also go on Ctrl/Cmd+Z.

Without a paired tab, tools run headless on an in-memory demo project.

### Security
- The bridge binds to 127.0.0.1 only and refuses browser origins other than localhost (or `--allow-origin`).
- The token is single-use. Unpaired tabs are ignored, and tabs can only answer calls, never issue them.
- There is no arbitrary-code tool. Arguments are repaired only when unambiguous (`normalize.ts`) and validated with Zod.

## WebMCP
When `document.modelContext` (or the older `navigator.modelContext`) exists, the active page's tools plus globals are registered through `provideContext` or `registerTool`. Without it, nothing happens.
