# Presence Debouncing & Global Broadcast Removal

This document describes Optimization Pass #4 across [`server/presence-scheduler.js`](../server/presence-scheduler.js) and [`server/index.js`](../server/index.js) to eliminate $O(N^2)$ presence and global connection broadcast storms during simultaneous joins and disconnects, plus response caching for `/api/boards/active`.

---

## 1. Problems Addressed

1. **Presence broadcast storm (`O(N^2)` packets on join/disconnect bursts):** Previously, every socket `connection`, `clientConnectionEvent`, `setCanvasUsername`, `add user`, and `disconnect` immediately emitted `io.to(board.id).emit('boardPresence', ...)` containing the full array of all connected usernames. When 100 users joined a single room together, `connection` + `clientConnectionEvent` alone produced ~10,100 `boardPresence` deliveries carrying hundreds of thousands of username strings.
2. **Unused global `connections` / `user_disconnected` broadcasts:** [`server/index.js`](../server/index.js) called `io.emit('connections', ...)` and `io.emit('user_disconnected', ...)` globally across **every socket in every room** on every connect and disconnect, even though [`src/lib/stores/socketStore.js`](../src/lib/stores/socketStore.js) does not listen to either event.
3. **Uncached `/api/boards/active` serialization:** Every landing/board-list visitor polls `/api/boards/active` every 8 seconds, causing `boards` filtering, sorting, and `JSON.stringify` on every HTTP request.

---

## 2. Changes Implemented

### A. Coalesced Per-Board Presence Scheduler ([`server/presence-scheduler.js`](../server/presence-scheduler.js))

`createPresenceScheduler({ io, debounceMs, maxWaitMs, getUsernames })` coalesces rapid `boardPresence` updates per room:

- **`schedule(board)`**: Debounces `boardPresence` emissions over `TRAZOS_PRESENCE_DEBOUNCE_MS` (`150 ms`) with an upper bound of `TRAZOS_PRESENCE_MAX_WAIT_MS` (`400 ms`) so steady trickles still refresh periodically while simultaneous join bursts collapse into 1–2 emits.
- **`clear(board)`**: Cancels any pending presence timer when the last user leaves a board (`board.sockets.size < 1`).
- Joining sockets still receive immediate state via `boardSessionInfo` on `connection`.

### B. Gating Unused Global Broadcasts & Caching `/api/boards/active` ([`server/index.js`](../server/index.js))

- **Disabled global `connections` / `user_disconnected` broadcasts by default:** Gated behind `TRAZOS_GLOBAL_CONNECTIONS_BROADCAST` (default `false`).
- **Cached `/api/boards/active`:** Caches the serialized JSON payload for `TRAZOS_ACTIVE_BOARDS_CACHE_MS` (`1000 ms`), invalidated when a new board is created or an empty board is removed.

---

## 3. Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `TRAZOS_PRESENCE_DEBOUNCE_MS` | `150` | Trailing debounce window in ms for `boardPresence` broadcasts (`0` emits immediately). |
| `TRAZOS_PRESENCE_MAX_WAIT_MS` | `400` | Maximum delay in ms before flushing `boardPresence` during continuous joins (`0` disables max-wait cap). |
| `TRAZOS_ACTIVE_BOARDS_CACHE_MS` | `1000` | TTL in ms for cached `GET /api/boards/active` JSON responses (`0` disables caching). |
| `TRAZOS_GLOBAL_CONNECTIONS_BROADCAST` | `false` | Set `true` to re-enable legacy server-wide `connections` / `user_disconnected` Socket.IO emits. |

---

## 4. Verification

- **Tests:** [`server/presence.test.js`](../server/presence.test.js) verifies `createPresenceScheduler` burst coalescing/timer cleanup and confirms a 10-client simultaneous join burst produces coalesced `boardPresence` packets with `0` global `connections`/`user_disconnected` broadcasts (`npm test`: `28/28` passing).
- **Load benchmark (`100` clients in `1` room, `30` drawers @ `30/s`, `memory=off`):**
  - `Join p95` dropped from `567.50–727.12 ms` down to **`326.00 ms`**.
  - Drawing phase stayed at **`2,843.4 outPkt/s`**, **`100%` delivery**, **`13.1%` CPU**, **`106.59 MB` RSS**, **`12.92 ms` EL p95**, **`65.39 ms` Lat p95**, **`0` errors**.
