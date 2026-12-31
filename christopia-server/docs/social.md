# Christopia Server Social & Private Journal (`social.mjs`)

Synchronous, I/O-free state transition and query module for Release D single-friend social sharing and encrypted private journal storage.

## Exports

### `applySocial(ctx, body)`

Synchronously validates `ctx` and `body`, mutates `ctx.db.social` in memory, and returns a JSON-serializable response object. Throws `SocialError` (an `Error` with `.status`, `.statusCode`, and `.code`) on any invalid input, authorization failure, or conflict.

### `readSocial(ctx)`

Synchronously returns `{ items: [...] }` containing only the social items visible to `ctx.username`. Never reads or returns any journal data.

## Context (`ctx`)

```js
{
  db,        // Plain object; caller persists ctx.db. `db.social` starts as `{}`.
  username,  // Authenticated actor username (`[a-zA-Z0-9._@-]{1,64}`).
  canShare,  // `(otherUsername) => boolean`, true only for reciprocal non-blocked active friends.
  now,       // Non-negative safe integer timestamp in ms (required by `applySocial`).
}
```

## Social Operations (`applySocial`)

### `op: "create"`

Creates a single-friend item (`to !== ctx.username` and `ctx.canShare(to) === true`).

- Required on all kinds: `op`, `kind`, `to`, `mutationId` (non-empty string, max 128 chars).
- Returns `{ item }` where `item` includes `id`, `kind`, `from` (`ctx.username`), `to`, `createdAt` (`ctx.now`), plus the validated payload fields.
- **Idempotency**: Retrying with the same `ctx.username` and `mutationId` and identical normalized payload returns the original `{ item }` without creating a duplicate. Reusing a `mutationId` with a different payload throws `409 Conflict`.

Supported `kind` values and bounds:

| `kind` | Required fields | Optional fields | Bounds |
| --- | --- | --- | --- |
| `message` | `text` | — | `text` 1–2000 chars |
| `post` | `text` | `title` | `text` 1–5000 chars, `title` 1–200 chars |
| `reply` | `parentId`, `text` | — | `parentId` 1–128 chars, `text` 1–2000 chars |
| `guestbook` | `text` | — | `text` 1–1000 chars |
| `event` | `title`, `date` | `text` | `title` 1–200 chars, `date` strict ISO 8601 date/datetime string with valid calendar date (1–64 chars), `text` 1–2000 chars |
| `photo` | `image` | `album`, `text`, `title` | `image` base64 data image URL or `http(s)` URL (1–200,000 chars), `album` 1–100 chars, `text` 1–1000 chars |
| `stroke` | `points` | `color` | `points` 1–1000 `{x, y}` or `[x, y]` with finite coords in `[-100000, 100000]`, `color` hex or named CSS color (1–32 chars) |

### `op: "remove"`

Revokes/removes an item by `{ op: "remove", id }`.

- Only the item's author (`item.from === ctx.username`) may remove it (`403` otherwise; `404` if unknown).
- Idempotent on retry by the same author (`{ removed: true, id }`).
- Removing a parent item hides all descendant `reply` items from `readSocial` and blocks new replies to it (`404`).

### `op: "rsvp"`

Records or updates an RSVP on a live `event` item via `{ op: "rsvp", id, response }`.

- `response` must be `"going"`, `"maybe"`, or `"declined"` (`400` otherwise).
- Only the authenticated recipient (`item.to === ctx.username`) who is an active non-blocked reciprocal friend of the sender (`ctx.canShare(item.from) === true`) may RSVP (`403` otherwise).
- Target `id` must exist as a live `event` (`404` if missing or removed, `400` if the item is not an `event`).
- Idempotent on repeat with the same `response`; sets `event.rsvp` (string) on the event item, returned in `{ item }` and visible on `readSocial(ctx)` for both `item.from` and `item.to`.

## Privacy & Blocking

- Items are visible in `readSocial(ctx)` only when `ctx.username` is `item.from` or `item.to` **and** `ctx.canShare(other)` returns `true`.
- When a user blocks or unfriends another user (`canShare` becomes `false`), both users immediately lose visibility of shared items and replies between them.
- `reply` creation is restricted to participants of the parent item (`403` otherwise), and `readSocial` hides any reply whose parent is missing or not visible.

## Private Journal Operations (`applySocial`)

Journal storage is keyed per `ctx.username` in `ctx.db.social.journals` and is completely isolated from `readSocial(ctx)`.

- **`{ op: "journalGet" }`**: Returns `{ vault, revision }` for `ctx.username` (`{ vault: null, revision: 0 }` when none exists).
- **`{ op: "journalPut", vault, expectedRevision }`**:
  - Validates `expectedRevision` as a non-negative safe integer; throws `409` if it does not match the current revision.
  - Enforces the encrypted vault shape from `Project 1 - Christopia/shared/contracts/journal-vault.js` (used by `apps/social/journal.js`):
    - `salt`: non-empty base64 string (max 256 chars)
    - `iterations` (optional): positive safe integer
    - `check`: `{ iv, data }` (non-empty base64 strings)
    - `pages`: `{ iv, data }` (non-empty base64 strings)
  - Rejects plaintext or unexpected fields with `400`.
  - Returns `{ vault, revision: expectedRevision + 1 }`.
