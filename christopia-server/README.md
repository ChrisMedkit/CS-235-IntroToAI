# christopia-server

Optional, loopback-only Node.js server (built-ins only, zero external dependencies, no deployment) for Christopia Release C.

## Security & Isolation Model

- **Loopback only**: Binds exclusively to `127.0.0.1` (or `::1` / `localhost`) on port `8787` by default. Non-loopback hosts are rejected.
- **Private data outside repo**: State is stored outside the repository (default `~/.christopia-server/data/state.json`). Configuring a data directory inside the repository is rejected.
- **Bearer token authentication**: Required on every endpoint except `GET /health`. Verified in constant time using `crypto.timingSafeEqual`.
- **No guests / no public admin**: Unauthenticated requests to any endpoint other than `GET /health` return `401 Unauthorized`. There are no admin endpoints.
- **Explicit exact-origin CORS**: Only exact origins listed in `CHRISTOPIA_CORS_ORIGINS` (or `CHRISTOPIA_CORS_ORIGIN`) receive `Access-Control-Allow-Origin` and `Vary: Origin`. Wildcards (`*`) are rejected at startup, and requests carrying an unconfigured `Origin` header receive `403 Forbidden`.

## Setup

Requires **Node.js >= 20** (tested on Node 26). No `npm install` is needed.

### Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `CHRISTOPIA_TOKEN` | Yes | — | Bearer token required for all authenticated endpoints. |
| `CHRISTOPIA_HOST` | No | `127.0.0.1` | Loopback bind address (`127.0.0.1`, `::1`, or `localhost`). |
| `CHRISTOPIA_PORT` | No | `8787` | TCP port (`0`–`65535`). |
| `CHRISTOPIA_DATA_DIR` | No | `~/.christopia-server/data` | Private directory for `state.json` (must be outside the repository). |
| `CHRISTOPIA_CORS_ORIGINS` | No | `""` | Comma-separated exact allowed origins (e.g. `http://127.0.0.1:4173`). |
| `CHRISTOPIA_CORS_ORIGIN` | No | `""` | Single exact allowed origin (fallback if `CHRISTOPIA_CORS_ORIGINS` is unset). |

### Start the Server

```bash
cd christopia-server
CHRISTOPIA_TOKEN="replace-with-random-token" \
CHRISTOPIA_CORS_ORIGINS="http://127.0.0.1:4173" \
npm start
```

## HTTP API Contract

All JSON responses include `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.

### `GET /health` (Public)

- **Auth**: None (only guest endpoint).
- **Response `200`**:
  ```json
  { "ok": true }
  ```

### `GET /status` (Authenticated)

- **Response `200`**:
  ```json
  {
    "metrics": [{ "at": 1700000000000, "files": 1, "jobs": 1 }],
    "jobs": [{ "id": "...", "status": "completed", "result": { "count": 4, "sum": 100, "mean": 25, "min": 10, "max": 40, "median": 25 } }],
    "lastBackupAt": 1700000005000
  }
  ```

### `POST /jobs` (Authenticated)

Runs a bounded summary statistics job synchronously and records it in operational history.

- **Request body**:
  ```json
  { "values": [10, 20, 30, 40] }
  ```
  - `values`: non-empty array of finite numbers (max `10,000` elements).
- **Response `201`**:
  ```json
  {
    "id": "uuid",
    "status": "completed",
    "result": {
      "count": 4,
      "sum": 100,
      "mean": 25,
      "min": 10,
      "max": 40,
      "median": 25
    }
  }
  ```

### `GET /files` (Authenticated)

- **Response `200`**:
  ```json
  {
    "files": [
      { "id": "note-1", "revision": 1, "item": { "title": "Example", "trashed": false } }
    ]
  }
  ```

### `PUT /files/:id` (Authenticated)

Creates or updates an opaque client Drive item (including `trashed` state) with optimistic concurrency and durable idempotency.

- **Path parameter `:id`**: `^[a-zA-Z0-9._-]+$`, `1`–`128` characters.
- **Request body**:
  ```json
  {
    "expectedRevision": 0,
    "mutationId": "client-uuid-1",
    "item": { "title": "Example", "trashed": false }
  }
  ```
- **Semantics**:
  - **Create expectation**: New files require `expectedRevision: 0`; any other value returns `409`.
  - **Stale revision**: If `expectedRevision !== currentRevision`, returns `409` `{ "error": "stale_revision", "currentRevision": ..., "expectedRevision": ... }`.
  - **Durable idempotency**: Repeating the same `:id`, `mutationId`, `expectedRevision`, and `item` returns `200` with the originally committed `{ id, revision, item }`, even across server restarts or backup/restore. Reusing the same `mutationId` with a different payload returns `409` `{ "error": "idempotency_conflict" }`.
- **Response `200`**:
  ```json
  { "id": "note-1", "revision": 1, "item": { "title": "Example", "trashed": false } }
  ```

## Storage & Strict Limits

- **Atomic writes**: Every mutation is serialized in-process and written via `write -> fsync -> rename` to `state.json` (`0600` file mode, `0700` directory mode).
- **Default limits**:
  - Max request body: `1 MiB` (`413` on exceed)
  - Max file item serialized size: `256 KiB` (`413` on exceed)
  - Max stored files: `500` (`413` on exceed)
  - Max `POST /jobs` values: `10,000` (`413` on exceed)
  - Bounded history: `100` recent jobs, `200` recent metric snapshots, `1,000` recent idempotency records.

## Local CLI Backup & Restore

Backup and restore are local-only CLI operations (never exposed over HTTP). There are no automatic or scheduled backups. Stop the server before running backup/restore against a live data directory.

```bash
cd christopia-server

# Create a SHA-256 checksummed v2 backup of state.json and (if present) online.json
node src/cli.mjs backup --out /path/to/outside-repo/christopia-backup.json [--data-dir /path/to/outside-repo/data]

# Check the format, data and checksum without restoring or accessing a live database
node src/cli.mjs verify-backup --in /path/to/outside-repo/christopia-backup.json

# Restore into a clean data directory (supports both v2 and existing v1 backups)
node src/cli.mjs restore --in /path/to/outside-repo/christopia-backup.json --data-dir /path/to/outside-repo/clean-data

# Overwrite an existing state.json or online.json (requires --force)
node src/cli.mjs restore --in /path/to/outside-repo/christopia-backup.json --force
```

### Included Data, Security Exclusions & Limitations

- **Included**: `state.json` (Drive files, jobs, metrics, idempotency records, `lastBackupAt`) and, if present, `online.json` (accounts, friends/requests/blocks, reports, social items, encrypted journal vaults, arcade boards, experiments, and used invite-code audit records).
- **Excluded on backup & restore**: Active `sessions` and unused/active `inviteCodes` are stripped for security. Restored users must sign in again, and previously unredeemed signup codes cannot be used after restore.
- **Validation & failure safety**: Backups are validated and SHA-256 verified before acquiring locks or writing. Both `.christopia.lock` and `.christopia-online.lock` are acquired to coordinate with online writes. If a restore fails mid-way (including partial writes), previous `state.json` and `online.json` are rolled back. Restoring into a non-empty target (`state.json` or `online.json` present) is refused without `--force`. With `--force`, a `v2` backup without `online.json` removes any stale `online.json` for a clean full-snapshot restore, whereas legacy `v1` backups are Home-only and never remove or overwrite an existing `online.json`.
- **Limitations**: Use a new output filename for each backup. Verification checks internal consistency. Keep a trusted copy separately because anyone who can replace the file can also replace its checksum. Backup files must be written outside both `CHRISTOPIA_DATA_DIR` and the repository. `createBackup` requires `state.json` to exist and refuses to run while `christopia-server` is live.

## Running Tests

```bash
cd christopia-server
npm test
```
