# Christopia Online Service (Release D)

Local-test-only online social service module (`src/online.mjs`) and local provisioning CLI (`src/online-admin.mjs`), designed to be wired by `POST /online/<action>` in the HTTP server.

## Security & Persistence Model

- **Invitations disabled by default**: `register` and `invite` return `403 invites_disabled` unless `CHRISTOPIA_ONLINE_INVITES=1` is set.
- **No open public signup**: Even when `CHRISTOPIA_ONLINE_INVITES=1` is set, `register` requires a valid one-use signup code provisioned locally via `src/online-admin.mjs`.
- **Local-only moderator assignment**: Roles (`user` or `moderator`) are assigned only via `src/online-admin.mjs` (`create-code --role moderator` or `set-role`). Any `role` field in `register` payloads is ignored.
- **Private atomic storage**: Persists to `online.json` (`0600` file mode) inside `dataDir` (`0700` directory mode, validated outside the repository). Operations are serialized in-process and guarded across processes by `.christopia-online.lock` using `write -> fsync -> rename`.
- **Cryptography & sessions**:
  - Passwords and one-time recovery codes are hashed with `crypto.scrypt` (random 16-byte salt) and verified with `crypto.timingSafeEqual`.
  - Session tokens and signup codes are cryptographically random and stored as SHA-256 hashes.
  - Sessions expire (`sessionTtlMs`, default 24 hours) and are revocable via `logout`, `logoutAll`, `recover`, or moderator suspension. A new sign-in keeps at most ten sessions for that account, expiring the oldest first.
- **Rate limiting**: Sliding-window rate limits on auth actions (`register`, `login`, `recover`) and authenticated actions (`429 rate_limited`).
- **Minimal data exposure**: Public profiles expose only `{ username, role, displayName, bio, decoration, privacy, away, awayMessage, presence, badges, suspended }`, hiding `bio`, `away`, and `presence` (`"hidden"`) when `privacy === "private"` for non-self viewers, and hiding `awayMessage` (`""`) from other users when the user is not `away`, has `privacy === "private"`, is not a reciprocal friend (including non-friends and revoked friendships), or is blocked. `away` remains boolean-only, and `awayMessage` is an optional plain string up to 160 characters without control characters.

## Local Provisioning CLI (`src/online-admin.mjs`)

```bash
cd christopia-server

# Provision a one-use user signup code
node src/online-admin.mjs create-code --role user --data-dir /path/to/outside-repo/data

# Provision a one-use moderator signup code
node src/online-admin.mjs create-code --role moderator --note "local mod" --data-dir /path/to/outside-repo/data

# Assign role to an existing account locally
node src/online-admin.mjs set-role --username alice --role moderator --data-dir /path/to/outside-repo/data

# List code metadata (used/unused status without revealing raw codes)
node src/online-admin.mjs list-codes --data-dir /path/to/outside-repo/data
```

## Module API

```js
import { createOnline } from "./src/online.mjs";

const dispatch = createOnline({ dataDir });
const { status, body } = await dispatch({ action, body: reqBody, token });
```

### Actions

| Action | Auth | Request Body | Response |
| --- | --- | --- | --- |
| `register` | Public (requires `CHRISTOPIA_ONLINE_INVITES=1` + valid one-use `code`) | `{ username, password, code }` | `201` `{ token, user, recoveryCode }` |
| `login` | Public | `{ username, password }` | `200` `{ token, user }` |
| `recover` | Public | `{ username, recoveryCode, password }` | `200` `{ ok: true, recoveryCode }` (rotates recovery code, revokes all sessions) |
| `logoutAll` | Token | `{}` | `200` `{ ok: true }` revokes every session of the authenticated account, including the caller |
| `logout` | Token | `{}` | `200` `{ ok: true }` (revokes current session) |
| `me` | Token | `{}` | `200` `{ user }` |
| `profile` | Token | `{ displayName?, bio?, decoration?, privacy?, away?, awayMessage? }` | `200` `{ user }` |
| `invite` | Token (`CHRISTOPIA_ONLINE_INVITES=1`) | `{ username }` | `200` `{ ok: true, target }` |
| `accept` | Token | `{ username }` | `200` `{ ok: true, friend }` |
| `revoke` | Token | `{ username }` | `200` `{ ok: true, target }` (cancels pending invite or removes friendship) |
| `block` | Token | `{ username }` | `200` `{ ok: true, blocked }` (also clears friendships/invites) |
| `unblock` | Token | `{ username }` | `200` `{ ok: true, unblocked }` |
| `report` | Token | `{ username, reason? }` | `201` `{ ok: true, report }` |
| `moderate` | Moderator Token | `{ username, suspended }` | `200` `{ ok: true, user }` (suspending revokes target's sessions) |
| `state` | Token | `{}` | `200` `{ user, friends, incoming, outgoing, blocked, reports, content }` |
| `social` | Token | Social payload object | `200` JSON result from `applySocial(ctx, body)` |

### `state` and `social.mjs` Integration

- `incoming`, `outgoing`, and `blocked` are objects keyed by `username` strings.
- `friends` is an array of public profile objects for reciprocal, non-blocked friends.
- `reports` contains all reports for moderators, and only self-submitted reports for regular users.
- `state.content` is produced by `readSocial(ctx)` and `social` calls `applySocial(ctx, body)` from `src/social.mjs`, where:
  - `ctx = { db, username, canShare, now }`
  - `db.social` is initialized to `{}`
  - `canShare(otherUsername)` returns `true` only when `otherUsername` is an active (non-suspended), non-blocked, reciprocal friend of `username`
  - `now` is the current timestamp in milliseconds
  - Errors thrown by `applySocial` with a numeric `.status` property are returned with that HTTP status.
