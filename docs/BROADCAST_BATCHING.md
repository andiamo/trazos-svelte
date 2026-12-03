# Broadcast Batching & `DRAGGED_BATCH` Optimization

This document details the two-stage event batching optimization implemented across [`server/broadcast-batcher.js`](../server/broadcast-batcher.js), [`server/index.js`](../server/index.js), [`src/lib/utils/dragBatcher.js`](../src/lib/utils/dragBatcher.js), and [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) to eliminate the $O(N^2)$ Socket.IO serialization and framing bottleneck in crowded rooms.

---

## 1. Problem Statement

Previously, every `mouseDragged` / `touchMoved` callback (~30–60 Hz per active drawer) emitted an individual `externalMouseEvent` packet containing repeated styling metadata (`color`, `scale`, `brush_id`, `layer`, `id`), and [`server/index.js`](../server/index.js) immediately called `socket.broadcast.to(roomId).emit('externalMouseEvent', data)` for each event.

In a single room of $N = 100$ clients with $K = 30$ simultaneous drawers at 30 events/sec:
- **Inbound:** ~900 individual Socket.IO frames/sec.
- **Outbound:** $900 \times 99 \approx 89{,}100$ individual WebSocket frames/sec serialized and written on a single Node.js event loop, saturating **99.7% CPU** and causing **1.78 s** p95 event-loop lag (see [`SERVER_PERFORMANCE.md`](./SERVER_PERFORMANCE.md)).

---

## 2. Two-Stage Architecture

```text
[Drawer Browser]                               [Server]                              [Room Peers]
gestureStart (PRESS)  ──immediate──▶ externalMouseEvent ──┐
gestureDrag (DRAGGED) ─▶ dragBatcher (33ms / 16 pts)      ├──▶ broadcastBatcher ──▶ io.to(room).emit('externalMouseBatch', [...])
                         └─▶ DRAGGED_BATCH / DRAGGED ─────┤      (25ms / 200 ev)      (serialized once per room tick;
gestureFinish (RELEASED) ─▶ flush() + RELEASED ───────────┘                            receivers skip item.id === $id)
```

### Stage 1: Client-Side Drag Batching (`DRAGGED_BATCH`)

Implemented in [`src/lib/utils/dragBatcher.js`](../src/lib/utils/dragBatcher.js) (`createDragBatcher`) and wired into [`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte):

- **Local rendering remains immediate:** `gestureDrag` still appends the `Toque` to `$currentGesture` synchronously so local drawing has zero added delay.
- **Compact buffering:** `dragBatcher.push({ x, y, t, layer, gestureId, id })` buffers pointer samples over a **`33 ms`** interval (or up to **`16` points**, whichever comes first).
- **Wire format:**
  - If `2+` points are buffered, it emits an `externalMouseEvent` with `e: 'DRAGGED_BATCH'`, `layer`, `gesture_id`, `id`, and `points: [[x, y, t], ...]`.
  - If only `1` point is buffered when flushed, it emits a compact `DRAGGED` event (`{ e: 'DRAGGED', x, y, t, layer, gesture_id, id }`), dropping `color`, `scale`, and `brush_id` which are already established on `PRESS`.
- **Strict ordering flushes:** `dragBatcher.flush()` is called synchronously before emitting `PRESS` (defensive on gesture switch), `RELEASED`, `CLOSE_JOIN`, and `deleteEvent`, and `dragBatcher.clear()` runs in `onDestroy`.

### Stage 2: Server-Side Room Broadcast Coalescing (`externalMouseBatch`)

Implemented in [`server/broadcast-batcher.js`](../server/broadcast-batcher.js) (`createRoomBroadcastBatcher`) and integrated into [`server/index.js`](../server/index.js):

- **API:**
  - `enqueue(socket, board, data)`: Queues `data` in `board.pendingBroadcasts` and starts a per-board `setTimeout` (`intervalMs`, default `25 ms`, `.unref()`-ed so it never blocks process shutdown). Flushes immediately if `board.pendingBroadcasts.length >= maxBatchSize` (default `200`).
  - `flush(board)`: Clears the board timer, empties `board.pendingBroadcasts`, and emits one `io.to(board.id).emit('externalMouseBatch', pending)` call for the entire room.
  - `clear(board)`: Cancels the pending timer and discards queued events without emitting.
- **Single-user room short-circuit:** When `board.sockets.size <= 1`, `enqueue` returns `false` without scheduling a timer or encoding any broadcast.
- **Single-encode room emit:** Calling `io.to(board.id).emit('externalMouseBatch', pending)` once per room tick lets Socket.IO serialize the batch payload **once** instead of once per incoming event per sender.
- **Receiver self-filtering:** Because `io.to(board.id)` delivers to all sockets in the room (including senders), [`TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte) skips any item in `externalMouseBatch` where `item.id === $id`.
- **Fallback mode:** Setting `TRAZOS_BROADCAST_BATCH_MS=0` causes `enqueue` to emit unbatched `socket.broadcast.to(board.id).emit('externalMouseEvent', data)` immediately.

---

## 3. Lifecycle, Ordering & Persistence Guarantees

In [`server/index.js`](../server/index.js):

- **Delete & disconnect ordering:** `broadcastBatcher.flush(board)` is called immediately before `deleteEvent` broadcasts and before `eraseDisconnectedUserTrazos` (when `board.sockets.size > 1`), ensuring clients never receive a deletion before the queued strokes being deleted.
- **Teardown & admin board erase:** `broadcastBatcher.clear(board)` is called in `eraseBoard` and when the last socket leaves a room (`board.sockets.size < 1`), preventing leaked timers or stale broadcasts.
- **Admin stats accounting:** `user.rawEvents` increments by `data.points.length` for `DRAGGED_BATCH` events (or `1` otherwise) so raw event totals stay accurate.
- **Replay compatibility (`previousLines`):** MongoDB stores `data` verbatim (so `DRAGGED_BATCH` also cuts DB documents per stroke), and `TrazosCanvas.svelte` routes both live `externalMouseBatch` items and `previousLines` replay items through `externalMouseEvent(data)`, which handles `PRESS`, `DRAGGED`, `DRAGGED_BATCH`, `RELEASED`, and `CLOSE_JOIN`.

---

## 4. Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `TRAZOS_BROADCAST_BATCH_MS` | `25` | Server room flush interval in ms. Set to `0` to disable server coalescing and emit unbatched `externalMouseEvent`. |
| `TRAZOS_BROADCAST_BATCH_MAX` | `200` | Maximum queued events per room before forcing an immediate flush. |

---

## 5. Trade-offs & Limitations

- **Latency vs. throughput:** Batching adds ~25–60 ms to remote stroke delivery (client `33 ms` + server `25 ms` worst case), while relative `Toque.t` timestamps keep remote stroke curve speed and timing identical.
- **Legacy client compatibility:** Clients must listen to `externalMouseBatch` and handle `DRAGGED_BATCH`; keeping `TrazosCanvas.svelte` subscribed to both `externalMouseEvent` and `externalMouseBatch` maintains compatibility with `TRAZOS_BROADCAST_BATCH_MS=0` and historical MongoDB events.
- **Persistence & recovery still separate:** This pass reduces Socket.IO CPU/packet overhead, but MongoDB per-event `insertOne` writes and Socket.IO `connectionStateRecovery` buffering are separate bottlenecks tracked in [`SERVER_PERFORMANCE.md`](./SERVER_PERFORMANCE.md).

---

## 6. Verification & Impact

- **Unit tests:** [`server/batching.test.js`](../server/batching.test.js) verifies room coalescing, solo-room skipping, and `createDragBatcher` batch/flush behavior (`npm test`: `22/22` passing).
- **Load benchmark (`100` clients in `1` room, `30` drawers @ `30/s`, `memory=off`):**
  - Outbound Socket.IO packets/sec: `89,905.7` → **`2,786.9` pkt/s** (**32x reduction**).
  - Server CPU: `99.7%` → **`13.6%`** (**7.3x reduction**).
  - Event-loop lag p95: `1,776.29 ms` → **`12.39 ms`** (**143x reduction**).
  - Broadcast latency p95: `1,686.95 ms` → **`65.80 ms`** (**25x reduction**).

Full benchmark methodology and tier-by-tier tables are recorded in [`SERVER_PERFORMANCE.md`](./SERVER_PERFORMANCE.md).
