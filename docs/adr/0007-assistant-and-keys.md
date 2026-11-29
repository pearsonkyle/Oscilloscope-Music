# 0007. In-page assistant and key handling

- Status: accepted
- Date: 2026-11-29

## Decision
- Phase 0 ships the OpenAI-compatible adapter (OpenAI, LM Studio, Ollama, vLLM, OpenRouter). The Anthropic adapter is Phase 1.
- Keys live only in `localStorage['phosphor.keys.<provider>']`. They are sent only as `Authorization` to the endpoint the user typed, directly from the browser. Endpoints must be `https://` or `http://localhost`. The e2e test checks that every request went only to the configured endpoint.
- Assistant text is rendered through marked and then `DOMPurify.sanitize` (styles, forms and inputs forbidden). The e2e test injects `<img onerror>` and `<script>` and checks that neither runs.
- The assistant sees only the active page's tools plus globals (`project_get_state`), and WebMCP registers the same subset.

## Consequences
- CSP `connect-src` allows `https:` and localhost, since the endpoint is user-chosen.
