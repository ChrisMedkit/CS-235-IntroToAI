# Christopia Local AI (`POST /ai`)

`christopia-server` provides an optional, opt-in local AI study tutor endpoint at `POST /ai`. It talks exclusively to a local Ollama instance at `http://127.0.0.1:11434/api/chat` when `CHRISTOPIA_AI_MODEL` is set, and returns `503 Service Unavailable` when offline or unconfigured.

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `CHRISTOPIA_AI_MODEL` | No | `""` (disabled) | Local Ollama model name (e.g. `llama3.2`). When unset or empty, `POST /ai` returns `503`. |

- **No automatic downloads**: `christopia-server` never pulls or installs models. If the configured model is not available locally, `POST /ai` returns `503`.
- **Fixed local endpoint**: Requests only go to `http://127.0.0.1:11434/api/chat`. Cloud endpoints and HTTP redirects are rejected.

## HTTP Contract: `POST /ai`

- **Authentication**: Requires the Home bearer token (`Authorization: Bearer <CHRISTOPIA_TOKEN>`). Exact-origin CORS enforcement applies.
- **Request body** (strictly `{ question, excerpts? }`; unknown fields are rejected with `400`):
  ```json
  {
    "question": "What does excerpt 1 say about photosynthesis?",
    "excerpts": [
      { "id": "ex-1", "text": "Photosynthesis converts light energy into chemical energy." }
    ]
  }
  ```
  - `question`: required non-empty string (max `4000` characters).
  - `excerpts`: optional array of at most `6` objects, each containing only:
    - `id`: non-empty unique string (max `128` characters).
    - `text`: string (max `16,000` characters).

- **Response `200`**:
  ```json
  {
    "answer": "[Source-backed] Photosynthesis converts light energy into chemical energy.",
    "citations": ["ex-1"]
  }
  ```
  - When `excerpts` are provided, `POST /ai` runs in **grounded extractive mode**:
    - Ollama is called with a per-request strict JSON schema (`{ supported, citations, quotes }`, where `citations` items are constrained via `enum` to the provided excerpt IDs) and `temperature: 0`.
    - Every returned quote is verified to appear verbatim in its cited excerpt, and the extracted evidence must pass query relevance gating against the question's non-stopword terms.
    - Responses are constructed deterministically from verified verbatim excerpt text, labeled `[Source-backed]`, and include only the verified citation IDs.
  - When `excerpts` are omitted or empty, Ollama is called with a JSON schema (`{ answer, citations }`) and answers are labeled `[General tutoring]` with `citations: []`.

- **Error / Refusal Behavior**:
  - `400`: Invalid JSON, unknown fields, missing/empty `question`, `> 6` excerpts, duplicate excerpt IDs, or size limit exceeded.
  - `401`: Missing or invalid Home bearer token.
  - `403`: Disallowed `Origin` header.
  - `502`: Model returned malformed output, exceeded response size (`256 KiB`), or returned citation IDs outside the provided `excerpts` (`invalid_citations`).
  - `503`: `CHRISTOPIA_AI_MODEL` is unset, Ollama is unreachable/offline, timed out (`10s`), or returned a non-200 / redirect status.
  - **Unsupported grounded claims**: If `excerpts` were provided and the model indicates `supported: false`, returns no valid citations, provides no verified verbatim quote from a cited excerpt, or the cited evidence fails query relevance gating, `POST /ai` refuses the unsupported claim with `200` and `{ "answer": "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.", "citations": [] }`.

## Privacy & Security Guarantees

- **No secret forwarding or logging**: `Authorization` headers, `CHRISTOPIA_TOKEN`, prompts, and responses are never forwarded to Ollama or logged.
- **User-supplied context only**: `POST /ai` never reads `store` files, jobs, metrics, or `dataDir`.
- **No model actions**: No tools or function calls are exposed to the model; model output is treated strictly as data.
- **Bounded resources**: Request body (`config.limits.maxBodyBytes`), excerpt count (`6`), Ollama timeout (`10,000 ms`), and Ollama response size (`256 KiB`) are all bounded.
