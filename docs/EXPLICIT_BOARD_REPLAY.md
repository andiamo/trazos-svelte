# Explicit Board Replay & `connectionStateRecovery` Removal

This document describes Optimization Pass #2: removing Socket.IO’s global in-memory `connectionStateRecovery` packet buffer from [`server/index.js`](../server/index.js) and replacing it with bounded, cursor-based **explicit board replay** across [`server/board-replay.js`](../server/board-replay.js), [`src/lib/stores/socketStore.js`](../src/lib/stores/socketStore.js), and [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte).

---

## 1. Why `connectionStateRecovery` Was Removed

Previously, `new Server(server, { connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 } })` instructed Socket.IO to retain every emitted packet across every room in RAM for 2 minutes. That created three problems:

1. **Unbounded RAM growth under load:** During high-traffic events, retaining 2 minutes of room broadcasts in V8 heap—including deleted/erased strokes and closed sessions—consumes RAM rapidly and causes heavy garbage collection pauses on a 2 GB droplet.
2. **State divergence on brief disconnects:** When a user's transport dropped, [`server/index.js`](../server/index.js) immediately ran `eraseDisconnectedUserTrazos` for other users while Socket.IO could still restore the user's old socket without resetting their canvas.
3. **Broken non-recovered reconnects:** [`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) only called `clientConnect()` once in `onMount`, so any reconnect after `> 2` minutes or a server restart left the client anonymous (`trazosId: null`) without replaying missed board state.

---

## 2. How Explicit Board Replay Works

### Per-Room Sequence & Bounded Buffer ([`server/board-replay.js`](../server/board-replay.js))

`createBoardReplayManager({ maxEventsPerBoard })` tracks monotonic sequence numbers (`board.seq`) and a bounded ring buffer (`board.replayBuffer`, capped at `TRAZOS_REPLAY_BUFFER_MAX = 2000` events per active room):

- **`recordDraw(board, data, timestamp)`**: Increments `board.seq`, appends `{ seq, kind: 'draw', data, timestamp, layer, trazosId, gestureId }`, and evicts oldest entries beyond `maxEventsPerBoard` while advancing `board.evictedBeforeSeq`.
- **`recordDelete(board, deleteData, timestamp)`**: Prunes matching `draw` entries from `board.replayBuffer` (freeing memory immediately and keeping snapshots clean) and appends `{ seq, kind: 'delete', data: deleteData, timestamp }` so reconnecting clients in delta mode also receive deletions.
- **`recordBoardReset(board)`**: Clears `board.replayBuffer` and advances `board.lastResetSeq` and `board.evictedBeforeSeq` on admin `eraseBoard`.
- **`getReplayForClient(board, sinceSeq)`**:
  - **Delta (`mode: 'delta'`)** when `sinceSeq` is valid (`0 <= sinceSeq <= board.seq`), `sinceSeq >= board.lastResetSeq`, and `sinceSeq >= board.evictedBeforeSeq`: returns only entries with `seq > sinceSeq` directly from memory (no MongoDB query needed even when persistence is enabled).
  - **Snapshot (`mode: 'snapshot'`)** when `sinceSeq` is `null` (fresh join), stale (`< evictedBeforeSeq` or `< lastResetSeq`), or `> board.seq` (after a server restart): returns active `draw` entries from `board.replayBuffer` (or queries MongoDB when `TRAZOS_MEMORY_ENABLED=true`).

### Client Reconnect Flow ([`socketStore.js`](../src/lib/stores/socketStore.js) & [`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte))

- `TrazosCanvas.svelte` tracks `lastSeenSeq` from `boardSessionInfo` (`currentSeq === 0`), `externalMouseBatch`, `externalMouseEvent`, `deleteEvent`, and `previousLines`.
- `handleSocketConnect()` runs on every Socket.IO `'connect'` event (initial mount and any subsequent reconnect), passing `{ id: _id, username, sinceSeq: lastSeenSeq }` to `clientConnect`.
- `handlePreviousLines(payload)` supports both `{ mode, lines, currentSeq }` and legacy arrays:
  - In `snapshot` mode, it clears `otherGestures` before queuing replay and skips duplicating the client's own strokes that already exist in `$layers` / `$currentGesture`.
  - In `delta` mode, it appends missed `draw` and `delete` items onto `replayQueue` without wiping existing canvas layers.

### Transport-Drop Grace Period

In [`server/index.js`](../server/index.js), `disconnect(reason)` distinguishes intentional leaves from transient network drops:

- **Clean disconnect (`reason === 'client namespace disconnect'`)** or **last user leaving the room**: erases user strokes immediately (and deletes the empty board).
- **Unintentional transport drop** (`transport close`, `ping timeout`, `transport error`) with other peers still in the room: waits `TRAZOS_DISCONNECT_ERASE_GRACE_MS` (default `15000 ms`). If the user's `trazosId` reconnects to the board before the timer fires, the pending erasure is cancelled.

---

## 3. Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `TRAZOS_REPLAY_BUFFER_MAX` | `2000` | Max retained events per active room in `boardReplay` (`0` disables in-memory buffer). |
| `TRAZOS_DISCONNECT_ERASE_GRACE_MS` | `15000` | Grace period before erasing a user's strokes on unexpected transport disconnect (`0` erases immediately). |

---

## 4. Verification

- **Tests:** [`server/replay.test.js`](../server/replay.test.js) verifies `createBoardReplayManager` (delta window, delete pruning + delta deletes, buffer eviction fallback to snapshot, and board reset) plus an end-to-end Socket.IO reconnect test (`npm test`: `24/24` passing).
- **Load benchmark (`100` clients in `1` room, `30` drawers @ `30/s`, `memory=off`):**
  - Outbound packets/s: **`2,767.1 pkt/s`**, `100%` delivery, `0` errors.
  - Server CPU: **`10.9%`**, RSS: **`108.98 MB`**, Event-loop lag p95: **`12.40 ms`**, Latency p95: **`65.57 ms`**.
