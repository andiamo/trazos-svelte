# Server Performance Testing & Baseline Benchmarks

This document explains how to run the automated server performance tests and load benchmarks in `trazos-svelte`, what each metric measures, and the baseline results recorded on the current unmodified server before applying optimizations.

---

## 1. Test Suite Architecture

The performance tooling lives under [`server/`](../server/) and is wired into [`package.json`](../package.json):

| File | Role |
| :--- | :--- |
| [`server/perf-probe.js`](../server/perf-probe.js) | Preloaded into spawned test servers via Node `--import`. Measures server CPU %, RSS/heap memory, and event-loop delay (`monitorEventLoopDelay`) over IPC without modifying [`server/index.js`](../server/index.js). |
| [`server/load-harness.js`](../server/load-harness.js) | Spawns isolated server instances on ephemeral ports (`startTestServer`) and simulates realistic Socket.IO drawing clients (`runClientLoadScenario`), including `clientConnectionEvent`, `PRESS`/`DRAGGED`/`RELEASED` strokes, presence updates, and `/api/boards/active` polling. |
| [`server/performance.test.js`](../server/performance.test.js) | Fast integration and scalability assertions executed by `npm test` (`node --test`). Verifies delivery, presence accuracy, room isolation, cleanup on disconnect, and latency/event-loop bounds across `[5, 15, 30]` simulated clients. |
| [`server/load-benchmark.js`](../server/load-benchmark.js) | Parameterized CLI benchmark (`npm run test:load`) that evaluates performance across a range of simulated clients (default `10,25,50,100`) and prints a summary comparison table or JSON output. |

---

## 2. Prerequisites

1. **Dependencies installed:**
   ```bash
   cd trazos-svelte
   npm install
   ```
2. **SvelteKit production build present:**
   [`server/index.js`](../server/index.js) imports `../build/handler.js`, so run a build if `./build/` does not exist yet:
   ```bash
   npm run build
   ```
3. **MongoDB (optional):**
   By default, the performance tests and benchmarks run with `TRAZOS_MEMORY_ENABLED=false` so they work out of the box and isolate Express/Socket.IO overhead. Pass `--memory=on` to `test:load` when benchmarking with a local MongoDB instance running.

---

## 3. Running the Performance Tests

### A. Automated Test Suite (`npm test`)

Runs all unit tests plus [`server/performance.test.js`](../server/performance.test.js):

```bash
npm test
```

To run only the server scalability and isolation tests:

```bash
node --test ./server/performance.test.js
```

To override the simulated client tiers used by `performance.test.js`:

```bash
TRAZOS_PERF_CLIENTS=10,25,50 npm test
```

### B. Full Load Benchmark (`npm run test:load`)

Evaluates server behavior across a range of simulated client counts:

```bash
npm run test:load
```

By default, this runs tiers `[10, 25, 50, 100]` in a single room with 30% of clients actively drawing at 30 events/sec for 3.5 seconds per tier (`memory=off`).

#### CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--clients=10,25,50,100` | `10,25,50,100` | Comma-separated client counts to evaluate. |
| `--rooms=1` | `1` | Number of rooms to distribute clients across (`1` = worst-case single-room fan-out). |
| `--drawer-ratio=0.3` | `0.3` | Fraction of connected clients actively emitting strokes (`min 1`). |
| `--rate=30` | `30` | Stroke events per second per active drawer (`PRESS`, `DRAGGED`, `RELEASED`). |
| `--duration=3500` | `3500` | Active drawing phase duration per tier in milliseconds. |
| `--settle=800` | `800` | Post-draw wait window in milliseconds to receive in-flight broadcasts. |
| `--memory=off\|on` | `off` | Enables MongoDB persistence (`TRAZOS_MEMORY_ENABLED=true`) on the spawned server. |
| `--client-batch=on\|off` | `on` | Coalesces `DRAGGED` points into `DRAGGED_BATCH` on simulated clients (matching `TrazosCanvas.svelte`). |
| `--http-poll=1000` | `1000` | Polls `GET /api/boards/active` every `N` ms (`0` disables polling). |
| `--url=http://...` | *(local)* | Benchmarks an already-running server instead of spawning a local child process. |
| `--json` | `false` | Outputs full JSON metrics instead of the formatted summary table. |

#### Common Scenarios

- **Single-room scaling (matches the 100-user event scenario):**
  ```bash
  npm run test:load -- --clients=10,25,50,100 --duration=2500
  ```
- **Multi-room comparison (100 clients spread across 5 rooms):**
  ```bash
  npm run test:load -- --clients=100 --rooms=5 --duration=2500
  ```
- **With MongoDB persistence enabled:**
  ```bash
  npm run test:load -- --clients=10,25,50,100 --memory=on
  ```
- **Against an external/staging server** *(note: server-side `CPU %`, `RSS MB`, and `EL p95` are reported as `n/a` when targeting `--url`)*:
  ```bash
  npm run test:load -- --url=http://localhost:3000 --clients=10,25,50
  ```

---

## 4. Metric Definitions

- **`Join p95`**: 95th percentile time from socket creation until both Socket.IO connection and `boardSessionInfo` are received after `clientConnectionEvent`.
- **`In/s`, `Out/s`, & `OutPkt/s`**: Inbound drawing point rate from drawers (`In/s`), total outbound logical point deliveries across all peer sockets (`Out/s`), and actual outbound Socket.IO packet rate (`OutPkt/s`, which drops below `Out/s` when room broadcast batching and `DRAGGED_BATCH` are active). For a single room of `N` clients, each logical point fans out to `N - 1` receivers.
- **`Deliv %`**: `(receivedBroadcasts / expectedBroadcasts) * 100`. Should stay at `100%`.
- **`Lat p50 / p95 / max`**: End-to-end delivery latency from sender `socket.emit` to receiver `externalMouseEvent` handler (measured with monotonic `performance.now()` in the same local process).
- **`CPU %`**: Server process CPU utilization (`(user + system) / wallTime * 100`). Because Node.js runs JavaScript on a single thread, **`~100%` means 1 vCPU core is fully saturated**.
- **`RSS MB`**: Server process Resident Set Size in megabytes at the end of the drawing phase.
- **`EL p95`**: 95th percentile Node.js event-loop delay (`monitorEventLoopDelay` with 10 ms resolution). Values spiking into hundreds/thousands of milliseconds indicate the server event loop is blocked and unable to keep up with incoming frames or HTTP requests.

---

## 5. Baseline Results (Unmodified Server)

Recorded on **2026-12-02** before any server or protocol optimizations.

### Test Environment

- **Hardware:** Apple M1 (8 cores), 16 GB RAM
- **OS / Runtime:** macOS, Node.js `v20.12.0`
- **Server mode:** `TRAZOS_MEMORY_ENABLED=false` (MongoDB disabled; measures pure Node.js + Socket.IO cost before adding database I/O and WiredTiger RAM overhead)
- **Workload:** `drawerRatio=0.3`, `rate=30/s` per drawer, `httpPollIntervalMs=1000`

### A. Single-Room Scaling (`10 -> 25 -> 50 -> 100` clients)

Command:
```bash
npm run test:load -- --clients=10,25,50,100 --duration=2500
```

| Clients | Rooms | Drawers | Join p95 | In/s | Out/s | Deliv % | Lat p50 | Lat p95 | Lat max | CPU % | RSS MB | EL p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 3 | 44.72ms | 87.1 | 784.0 | 100% | 1.55ms | 4.69ms | 20.99ms | 7.4% | 77.47 | 11.31ms | 0 |
| 25 | 1 | 8 | 58.54ms | 231.3 | 5,550.7 | 100% | 4.57ms | 8.17ms | 28.12ms | 14.5% | 100.58 | 12.65ms | 0 |
| 50 | 1 | 15 | 161.76ms | 439.4 | 21,532.5 | 100% | 6.48ms | 11.77ms | 20.82ms | 30.1% | 106.63 | 13.00ms | 0 |
| **100** | **1** | **30** | **385.19ms** | **908.1** | **89,905.7** | **100%** | **501.01ms** | **1,686.95ms** | **1,913.38ms** | **99.7%** | **111.02** | **1,776.29ms** | **0** |

### B. Single-Room vs. Multi-Room at 100 Clients

Command:
```bash
npm run test:load -- --clients=100 --rooms=5 --duration=2500
```

| Clients | Rooms | Drawers | Join p95 | In/s | Out/s | Deliv % | Lat p50 | Lat p95 | Lat max | CPU % | RSS MB | EL p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 1 | 30 | 385.19ms | 908.1 | 89,905.7 | 100% | 501.01ms | 1,686.95ms | 1,913.38ms | 99.7% | 111.02 | 1,776.29ms | 0 |
| 100 | 5 | 30 | 267.80ms | 877.9 | 16,679.9 | 100% | 5.91ms | 10.81ms | 20.07ms | 29.7% | 108.58 | 13.21ms | 0 |

### C. Fast CI Suite (`npm test`)

Running `node --test` (`5, 15, 30` clients, `duration=900ms`) completed 19/19 subtests in ~6.1s:

- `5` clients: `190.2` out/s, `lat p50/p95 = 1.28 / 2.37 ms`, `CPU = 2.8%`, `RSS = 79.27 MB`, `EL p95 = 11.11 ms`
- `15` clients: `1,691.4` out/s, `lat p50/p95 = 2.37 / 4.12 ms`, `CPU = 8.6%`, `RSS = 82.52 MB`, `EL p95 = 11.33 ms`
- `30` clients: `6,309.6` out/s, `lat p50/p95 = 5.74 / 10.63 ms`, `CPU = 11.9%`, `RSS = 93.11 MB`, `EL p95 = 11.31 ms`

---

## 6. Key Findings from the Baseline

1. **Quadratic broadcast saturation at 100 users in one room:**
   Going from 50 to 100 clients in a single room multiplies outbound messages by ~4.2x (`21.5k/s` to `89.9k/s`). At `89.9k/s`, the single Node.js event loop hits **99.7% CPU** and stalls for **1.78s (p95)** even on an Apple M1 with MongoDB turned off.
2. **Room partitioning drops CPU by >3x:**
   Splitting those same 100 clients across 5 rooms reduces outbound fan-out from `89.9k/s` to `16.7k/s`, bringing CPU down from **99.7% to 29.7%** and p95 latency from **1,687 ms to 10.8 ms**.
3. **Production impact on 1 vCPU / 2 GB RAM with MongoDB enabled:**
   On a smaller cloud vCPU with `TRAZOS_MEMORY_ENABLED=true`, Socket.IO's `connectionStateRecovery` 2-minute packet buffer, per-mousemove MongoDB `insertOne` writes, unbounded `previousLines` queries, and 100 ms admin `$facet` aggregations stack on top of this Socket.IO fan-out bottleneck.
4. **Target optimization benchmarks:**
   Use `npm run test:load -- --clients=10,25,50,100` (and `--memory=on` where MongoDB is available) after each optimization pass—such as batching `DRAGGED` frames, disabling `connectionStateRecovery`, batching/summarizing MongoDB persistence, and debouncing presence—to verify reductions in `OutPkt/s`, `CPU %`, `EL p95`, and `Lat p95`.

---

## 7. Optimization Pass #1: Client `DRAGGED_BATCH` + Server Room Broadcast Coalescing

Implemented via [`src/lib/utils/dragBatcher.js`](../src/lib/utils/dragBatcher.js), [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte), [`server/broadcast-batcher.js`](../server/broadcast-batcher.js), and [`server/index.js`](../server/index.js) (`TRAZOS_BROADCAST_BATCH_MS=25`, `TRAZOS_BROADCAST_BATCH_MAX=200`). See [`BROADCAST_BATCHING.md`](./BROADCAST_BATCHING.md) for architecture and implementation details.

Command:
```bash
npm run test:load -- --clients=10,25,50,100 --duration=2500
```

| Clients | Rooms | Drawers | Join p95 | In/s | Out/s | OutPkt/s | Deliv % | Lat p50 | Lat p95 | Lat max | CPU % | RSS MB | EL p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 3 | 49.22ms | 87.6 | 788.2 | 275.9 | 100% | 61.29ms | 63.43ms | 64.90ms | 5.3% | 83.55 | 11.48ms | 0 |
| 25 | 1 | 8 | 58.31ms | 236.0 | 5,665.2 | 697.8 | 100% | 60.24ms | 63.36ms | 66.35ms | 7.3% | 86.92 | 11.59ms | 0 |
| 50 | 1 | 15 | 160.47ms | 438.8 | 21,500.6 | 1,383.6 | 100% | 60.45ms | 64.46ms | 87.65ms | 10.9% | 98.98 | 12.35ms | 0 |
| **100** | **1** | **30** | **391.38ms** | **883.8** | **87,499.6** | **2,786.9** | **100%** | **59.56ms** | **65.80ms** | **75.47ms** | **13.6%** | **109.42** | **12.39ms** | **0** |

At **100 clients in 1 room**:
- Outbound Socket.IO packets/sec dropped **32x** (`89,905.7` → `2,786.9` pkt/s).
- Server CPU dropped **7.3x** (`99.7%` → `13.6%`).
- Event-loop lag p95 dropped **143x** (`1,776.29 ms` → `12.39 ms`).
- Broadcast latency p95 dropped **25x** (`1,686.95 ms` → `65.80 ms`).

---

## 8. Optimization Pass #2: Explicit Board Replay (Removing `connectionStateRecovery`)

Removed Socket.IO's 2-minute global `connectionStateRecovery` RAM buffer and replaced it with bounded per-room cursor replay and transport-drop grace handling via [`server/board-replay.js`](../server/board-replay.js), [`server/index.js`](../server/index.js), [`src/lib/stores/socketStore.js`](../src/lib/stores/socketStore.js), and [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte). See [`EXPLICIT_BOARD_REPLAY.md`](./EXPLICIT_BOARD_REPLAY.md) for details.

Command:
```bash
npm run test:load -- --clients=10,25,50,100 --duration=2500
```

| Clients | Rooms | Drawers | Join p95 | In/s | Out/s | OutPkt/s | Deliv % | Lat p50 | Lat p95 | Lat max | CPU % | RSS MB | EL p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 3 | 61.61ms | 88.1 | 792.9 | 277.8 | 100% | 61.19ms | 64.73ms | 69.25ms | 4.3% | 78.38 | 12.28ms | 0 |
| 25 | 1 | 8 | 71.07ms | 235.4 | 5,650.1 | 695.9 | 100% | 60.42ms | 63.41ms | 67.11ms | 6.1% | 87.02 | 11.76ms | 0 |
| 50 | 1 | 15 | 209.09ms | 444.4 | 21,775.4 | 1,382.6 | 100% | 59.97ms | 66.54ms | 75.55ms | 9.4% | 99.05 | 12.62ms | 0 |
| **100** | **1** | **30** | **567.50ms** | **889.4** | **88,054.5** | **2,767.1** | **100%** | **60.50ms** | **65.57ms** | **72.03ms** | **10.9%** | **108.98** | **12.40ms** | **0** |

---

## 9. Optimization Pass #3: MongoDB Write Batching, In-Memory Admin Stats, Indexed Deletes & Replay Limit

Implemented via [`server/mongo-lines-store.js`](../server/mongo-lines-store.js), [`server/board-stats.js`](../server/board-stats.js), and [`server/index.js`](../server/index.js) (`TRAZOS_MONGO_FLUSH_MS=250`, `TRAZOS_MONGO_BATCH_MAX=200`, `TRAZOS_MEMORY_REPLAY_LIMIT=2000`, `TRAZOS_ADMIN_STATE_INTERVAL_MS=500`). See [`MONGODB_OPTIMIZATION.md`](./MONGODB_OPTIMIZATION.md) for details and droplet `wiredTigerCacheSizeGB` guidance.

Regression benchmark (`memory=off`, `100` clients in `1` room):
- `2,883.4 outPkt/s`, `100%` delivery, `11.7%` CPU, `103.08 MB` RSS, `11.83 ms` EL p95, `65.46 ms` Lat p95, `0` errors.

---

## 10. Optimization Pass #4: Presence Debouncing, Global Broadcast Removal & `/api/boards/active` Cache

Implemented via [`server/presence-scheduler.js`](../server/presence-scheduler.js) and [`server/index.js`](../server/index.js) (`TRAZOS_PRESENCE_DEBOUNCE_MS=150`, `TRAZOS_PRESENCE_MAX_WAIT_MS=400`, `TRAZOS_ACTIVE_BOARDS_CACHE_MS=1000`, `TRAZOS_GLOBAL_CONNECTIONS_BROADCAST=false`). See [`PRESENCE_OPTIMIZATION.md`](./PRESENCE_OPTIMIZATION.md) for details.

Command:
```bash
npm run test:load -- --clients=10,25,50,100 --duration=2500
```

| Clients | Rooms | Drawers | Join p95 | In/s | Out/s | OutPkt/s | Deliv % | Lat p50 | Lat p95 | Lat max | CPU % | RSS MB | EL p95 | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 1 | 3 | 51.68ms | 87.9 | 791.0 | 277.1 | 100% | 61.27ms | 65.01ms | 70.22ms | 5.6% | 82.91 | 12.07ms | 0 |
| 25 | 1 | 8 | 63.45ms | 235.4 | 5,648.5 | 695.7 | 100% | 61.25ms | 64.76ms | 70.81ms | 8.1% | 87.88 | 12.25ms | 0 |
| 50 | 1 | 15 | 161.00ms | 442.3 | 21,673.1 | 1,403.2 | 100% | 60.11ms | 63.46ms | 70.54ms | 11.3% | 98.30 | 12.26ms | 0 |
| **100** | **1** | **30** | **326.00ms** | **878.7** | **86,990.2** | **2,843.4** | **100%** | **55.36ms** | **65.39ms** | **75.52ms** | **13.1%** | **106.59** | **12.92ms** | **0** |

`Join p95` at 100 simultaneous clients dropped to **`326.00 ms`** (from `567.50–727.12 ms`), while drawing throughput remained steady at **`13.1%` CPU** and **`12.92 ms` EL p95**.

---

## 11. Optimization Pass #5: Single-Room Capacity Guardrail (`TRAZOS_ROOM_MAX_CLIENTS`)

Implemented in [`server/index.js`](../server/index.js), [`src/lib/stores/socketStore.js`](../src/lib/stores/socketStore.js), [`src/lib/components/canvas/TrazosCanvas.svelte`](../src/lib/components/canvas/TrazosCanvas.svelte), [`src/lib/components/dialogs/RoomFullDialog.svelte`](../src/lib/components/dialogs/RoomFullDialog.svelte), and [`src/routes/board/[room]/+page.svelte`](../src/routes/board/[room]/+page.svelte):

- **`TRAZOS_ROOM_MAX_CLIENTS`** (default `250`, set `0` to disable): When an incoming connection targets a room that already has `>= TRAZOS_ROOM_MAX_CLIENTS` sockets, the server emits `boardFull` (`{ roomId, maxClients, onlineUsers }`) and disconnects the socket without adding it to the room or broadcasting presence.
- **Client handling:** `socketStore.js` sets `$boardFull` and disconnects cleanly (preventing reconnect loops), `TrazosCanvas.svelte` blocks local drawing/shortcuts, and `RoomFullDialog.svelte` displays a localized (`es`/`en`) modal informing the participant and offering actions to go back to the home page (`/`) or start a new board.
- **Tests:** [`server/room-capacity.test.js`](../server/room-capacity.test.js) verifies rejection at capacity, room isolation, slot recovery on disconnect, and `TRAZOS_ROOM_MAX_CLIENTS=0` unlimited behavior.





