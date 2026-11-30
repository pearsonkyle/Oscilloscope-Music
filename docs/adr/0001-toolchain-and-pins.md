# 0001. Toolchain and version pins

- Status: accepted
- Date: 2026-11-29

## Context
The brief asked to pin and verify versions in the first spike. Only three.js r187 and the R3F v10 constraint had been verified beforehand.

## Decision
Exact pins, checked against the npm registry on 2026-11-29:

| Package | Version | License |
|---|---|---|
| three / @types/three | 0.187.0 | MIT |
| react / react-dom | 19.3.1 | MIT |
| vite | 8.4.0 | MIT |
| vitest | 5.1.2 | MIT |
| typescript | **6.0.3** (not 7.x) | Apache-2.0 |
| typescript-eslint | 8.74.0 | MIT |
| zod | 4.6.7 (built-in `z.toJSONSchema`, so no zod-to-json-schema) | MIT |
| zustand | 5.1.0 | MIT |
| onnxruntime-web | 1.31.1 | MIT |
| demucs-web | 1.0.2 | MIT |
| @modelcontextprotocol/sdk | 1.32.2 | MIT |
| ws | 8.23.1 | MIT |
| dompurify | 3.5.0 | MPL-2.0 OR Apache-2.0 |
| marked | 18.3.0 | MIT |
| mediabunny | 1.66.5 (not yet used; MPL-2.0 confirmed) | MPL-2.0 |
| @playwright/test | 1.65.1 | Apache-2.0 |
| dependency-cruiser | 18.9.0 | MIT |
| pnpm | 10.28.0 | MIT |

TypeScript is held at 6.0.x because `typescript` `latest` is now 7.0 (the native port) and typescript-eslint 8.74 declares `typescript <6.1.0`.

## Consequences
- Move to TS 7 when typescript-eslint supports it (one ADR then).
- Mediabunny's MPL-2.0 is file-level copyleft. Using it unmodified as a dependency is compatible with an MIT app. Modified Mediabunny files would have to stay MPL.
