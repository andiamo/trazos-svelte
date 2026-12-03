# MongoDB Persistence & Query Optimizations

This document describes Optimization Pass #3 across [`server/mongo-lines-store.js`](../server/mongo-lines-store.js), [`server/board-stats.js`](../server/board-stats.js), and [`server/index.js`](../server/index.js) to eliminate per-event database round-trips, periodic `$facet` aggregations, unindexed deletes, and unbounded snapshot reads.

---

## 1. Problems Addressed

1. **Per-event `await insertOne(...)`:** Every `externalMouseEvent` awaited an individual MongoDB `insertOne`, blocking the socket handler and creating hundreds of DB round-trips per second under multi-user drawing load.
2. **100 ms `$facet` aggregation for `/admin`:** `scheduleAdminState()` fired on every draw event without checking if any admin socket was connected, and `buildAdminState()` ran an expensive `$facet` aggregation across all `lines` for every active board every 100 ms (plus `O(users * activeStrokes)` scans).
3. **Unindexed `'data.id'` deletes & `pruneBoardIfNeeded` aggregations:** `deleteMany` included an unindexed `'data.id'` `$or` branch, and `autoEraseOldTrazos` ran a `$sort` + `$skip` aggregation on every `RELEASED` event.
4. **Unbounded `previousLines` snapshots:** `TRAZOS_MEMORY_REPLAY_LIMIT` defaulted to `0` (unlimited), pulling arbitrary amounts of history into Node RAM for late joiners.

---

## 2. Changes Implemented

### A. Buffered `insertMany` Write Queue ([`server/mongo-lines-store.js`](../server/mongo-lines-store.js))

`createMongoLinesStore` decouples socket event handling from MongoDB writes while preserving delete/read consistency:

- **`enqueueInsert(doc)`**: Buffers documents in memory and flushes asynchronously via `collection.insertMany(batch, { ordered: false })` every `TRAZOS_MONGO_FLUSH_MS` (`250 ms`) or when `TRAZOS_MONGO_BATCH_MAX` (`200` docs) is reached.
- **Delete barriers (`deleteBoard`, `deleteUser`, `deleteUserLayer`, `deleteByGestureIds`)**: Synchronously strip matching un-flushed docs from `pendingDocs` and chain the `deleteMany` after any in-flight `insertMany` completes, preventing stale queued writes from reappearing after a delete.
- **Consistent snapshots (`loadBoardSnapshot`)**: Flushes pending writes first, then queries the latest `limit` documents (`sort({ timestamp: -1 }).limit(limit)` reversed back into chronological order).

### B. In-Memory Admin Stats & FIFO Auto-Erase ([`server/board-stats.js`](../server/board-stats.js))

- **Incremental counters:** `recordDrawStats`, `recordLayerDeleteStats`, `recordUserDeleteStats`, and `recordResetStats` maintain `board.stats`, `board.userStatsByTrazosId`, and `board.activeStrokesBySocket` (O(1) active-stroke lookup) in memory.
- **Lazy one-time DB seeding:** Only if an admin connects to a board with pre-existing DB rows (`timestamp < board.createdAt`) does `seedUnseededBoardStats` query MongoDB once; ongoing `/admin` refreshes are served purely from RAM at `TRAZOS_ADMIN_STATE_INTERVAL_MS` (`500 ms`), and `scheduleAdminState()` is a no-op when `adminSockets.size === 0`.
- **FIFO auto-erase:** `board.completedStrokesFifo` tracks completed `gestureId`s in memory (seeded once if pre-existing DB rows exist) and `popStaleCompletedStrokes` + `linesStore.deleteByGestureIds` remove old strokes without running `$sort` + `$skip` aggregations on `RELEASED`.

### C. Indexed Deletes & Bounded Replay Limit ([`server/index.js`](../server/index.js))

- Removed the unindexed `'data.id'` `$or` clause from `deleteUser` and `deleteUserLayer` (since `trazosId` and `user` are always populated on insert).
- Added `{ board: 1, id: 1 }` (`board_id_idx`) and `{ board: 1, event: 1, timestamp: -1 }` (`board_event_timestamp_idx`) indexes in `initDB()`.
- Changed `TRAZOS_MEMORY_REPLAY_LIMIT` default from `0` to `2000` (set `0` to disable the limit).

---

## 3. Configuration & Deployment Notes

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `TRAZOS_MONGO_FLUSH_MS` | `250` | Buffered `insertMany` flush interval in ms (`0` flushes immediately). |
| `TRAZOS_MONGO_BATCH_MAX` | `200` | Max queued line docs before forcing an immediate `insertMany` flush. |
| `TRAZOS_MEMORY_REPLAY_LIMIT` | `2000` | Max historical events returned on a MongoDB `snapshot` replay (`0` = unlimited). |
| `TRAZOS_ADMIN_STATE_INTERVAL_MS` | `500` | Minimum interval in ms between `admin:state` pushes. |

**Production droplet note (2 GB RAM):** When running `mongod` on the same 1 vCPU / 2 GB RAM host as Node.js, configure MongoDB's WiredTiger cache (`storage.wiredTiger.engineConfig.cacheSizeGB: 0.25` in `/etc/mongod.conf` or `--wiredTigerCacheSizeGB 0.25`) so MongoDB does not reserve >512 MB of RAM alongside Node.

---

## 4. Verification

- **Unit tests:** [`server/mongo-store.test.js`](../server/mongo-store.test.js) tests `createMongoLinesStore` (batching, delete ordering against in-flight `insertMany`, no `'data.id'` scan, bounded latest-N snapshots) and `board-stats` counters/FIFO pruning (`npm test`: `26/26` passing).
- **Load benchmark (`100` clients in `1` room, `memory=off` regression check):** `2,883.4 outPkt/s`, `100%` delivery, `11.7%` CPU, `103.08 MB` RSS, `11.83 ms` EL p95, `65.46 ms` Lat p95. Use `npm run test:load -- --memory=on` on any host with MongoDB running to verify persisted throughput end-to-end.
