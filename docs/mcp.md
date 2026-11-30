# Driving PHOSPHOR from an agent (MCP)

Every surface (UI buttons, the in-page assistant, WebMCP and this server) calls the same tool registry in `packages/core/src/tools`. Mutations go through the command bus, so they are undoable in the UI.

## Tools (schema v0.10.0)

Since v0.9.0 every layer's trace is its own sound (X = left, Y = right; ADR 0016). `picture` is `{x, y, scale, spin}`: `scale` is size and volume at once, `x`/`y` place the trace (a DC offset, not heard). `pulse` and `warp` were removed. With an imported track, each layer plots its band of the track and `scale` is that band's volume. `color`, `intensity`, `persistence` and `glow` are the screen only.

| Tool | Args | Undoable |
|---|---|---|
| `project_get_state` | `include?: ("layers"\|"story"\|"stems")[]` | – |
| `layer_add` | `type`, `stemId?`, `color?`, `name?` | ✓ |
| `layer_update` | `layerId`, `patch{color,intensity,persistence,glow,freqHz,freqLock,visible,name,shape,seq,synth(partial),picture(partial)}` | ✓ |
| `visual_match` | `layerId`, `k?` (1..9, default 3), `apply?` (default false), `lookId?` | ✓ (when `apply`) |
| `seq_set_pattern` | `layerId`, `pattern` (e.g. `"A1 . A2~ C2> \| A1 . . ."`: note, `.` rest, `>` accent, `~` slide; 1-64 steps), `gate?` | ✓ |
| `seq_set_step` | `layerId`, `step` (0-based), `note?` (`"E2"`, MIDI 12-108, or `null` = rest), `accent?`, `slide?` | ✓ |
| `seq_transpose` | `layerId`, `semitones` (-24..24) | ✓ |
| `seq_set_length` | `layerId`, `steps` (1-64; grow repeats, shrink cuts) | ✓ |
| `scene_arrange` | `layout`: `frame` \| `grid` \| `row` \| `centre` (position and size only; size is volume) | ✓ |
| `preset_list` | – | – |
| `preset_load` | `presetId` (see `preset_list`) | ✓ |
| `project_set_tempo` | `bpm`, `name?` | ✓ |
| `scope_set_signal` | `mode`: `studio` (default; every layer is drawn as its own trace, and you hear their sum) \| `scope` (one X/Y signal draws every layer and is the sound; the WAV draws the scene on a real scope) | ✓ |
| `scope_still` | `atSec?` (0.5), `windowMs?` (100), `size?` (384), `color?` (`layers`\|`mono`), `layerId?` (one layer alone). Returns a PNG image (XY picture above the L/R waveforms) and metrics | – |
| `story_template` | `bars?` (stretch the classic 128-bar arc on the 8-bar grid) | ✓ |
| `story_detect_sections` | `unit?` (1\|4\|8\|16\|32 bars, default 8), `keepOffset?`. Needs an imported track (in the tab) | ✓ |
| `story_set_sections` | `sections[{id?, role, bars, label?}]` in play order, `snap?` (default 8). Roles: `intro`\|`build`\|`drop`\|`breakdown`\|`drop2`\|`outro`. An existing `id` keeps that card | ✓ |
| `story_update_section` | `sectionId`, `patch{label, role, bars, energy (0..1), transition (cut\|morph\|flash), palette (full\|mono\|rotate), note, layers{layerId:{visible, intensity, picture(partial)}}}` | ✓ |
| `story_set_bible` | `title?`, `theme?`, `motifs?[{layerId, name, meaning?}]` | ✓ |
| `story_set_timing` | `enabled?`, `offsetSec?` (song time of the first downbeat) | ✓ |
| `video_set` | any of `format` (`portrait_9x16`\|`feed_4x5`\|`square_1x1`\|`landscape_16x9`), `resolution` (720\|1080), `fps` (30\|60), `durationSec`, `title`, `artist`, `overlays{title,legend,noteRoll,spectrum,progress}` | ✓ |
| `bridge_status` | – | – |
| `bridge_pair` | `token` | – |

Story sections change how layers look over song time (visibility, brightness, size, colors, transitions), never their notes, so `scope_still`, Scope WAV and video export all follow the story and the WAV still draws what is on screen.

`visual_match` measures how a layer sounds (register, punch, density, sustain, noise, pitch motion; from its band of the imported track when one is loaded, else from its pattern) and ranks a hand-made look table (ADR 0015). With `apply` it changes only shape, spin and trail (a new shape is also a new timbre, because the trace is the sound); place, size, color, notes and synth settings are kept. Follow it with `scope_still` to check the picture.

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

## Streamable HTTP (remote clients)

```bash
pnpm --filter @phosphor/mcp-server start -- --http 8787
# [phosphor-mcp] Streamable HTTP MCP at http://127.0.0.1:8787/mcp
# [phosphor-mcp] token: …  (send as "Authorization: Bearer <token>")
```

- Binds to 127.0.0.1 by default. `--http-host 0.0.0.0` exposes it to the network (a warning is printed); put it behind TLS if you do.
- Every request needs `Authorization: Bearer <token>`. The token is random per start unless you pass `--http-token` or set `PHOSPHOR_MCP_TOKEN` (16+ characters).
- The Host header must match a local name when bound locally (DNS-rebinding guard), and a browser `Origin` must be listed with `--allow-origin`.
- Stateless: each POST gets a fresh server over one shared headless project and the same tab bridge, so `bridge_pair` works here too. There is still no code-execution tool.
