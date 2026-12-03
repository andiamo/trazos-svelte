import test from 'node:test'
import assert from 'node:assert/strict'
import { createMongoLinesStore } from './mongo-lines-store.js'
import {
    mergeSeededBoardStats,
    popStaleCompletedStrokes,
    recordDrawStats,
    recordLayerDeleteStats,
    recordResetStats,
    recordUserDeleteStats
} from './board-stats.js'

function createMockCollection() {
    const docs = []
    const ops = []
    let insertDelayMs = 0

    return {
        docs,
        ops,
        setInsertDelay(ms) {
            insertDelayMs = ms
        },
        async insertMany(batch, options) {
            ops.push({ type: 'insertMany', count: batch.length, options })
            if (insertDelayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, insertDelayMs))
            }
            docs.push(...batch)
            return { insertedCount: batch.length }
        },
        async deleteMany(filter) {
            ops.push({ type: 'deleteMany', filter })
            let deleted = 0
            for (let i = docs.length - 1; i >= 0; i--) {
                if (matchesFilter(docs[i], filter)) {
                    docs.splice(i, 1)
                    deleted++
                }
            }
            return { deletedCount: deleted }
        },
        find(filter) {
            let result = docs.filter((d) => matchesFilter(d, filter))
            return {
                project() { return this },
                sort(spec) {
                    const dir = spec?.timestamp === -1 ? -1 : 1
                    result = [...result].sort((a, b) => (a.timestamp - b.timestamp) * dir)
                    return this
                },
                limit(n) {
                    result = result.slice(0, n)
                    return this
                },
                async toArray() {
                    return result.map((d) => ({ data: d.data, timestamp: d.timestamp }))
                }
            }
        }
    }
}

function matchesFilter(doc, filter) {
    if (filter.board && doc.board !== filter.board) return false
    if (filter.layer !== undefined && doc.layer !== filter.layer) return false
    if (filter.id && filter.id.$in && !filter.id.$in.includes(doc.id)) return false
    if (filter.$or) {
        const anyMatch = filter.$or.some((clause) => {
            if (clause.trazosId !== undefined) return doc.trazosId === clause.trazosId
            if (clause.user !== undefined) return doc.user === clause.user
            return false
        })
        if (!anyMatch) return false
    }
    return true
}

test('createMongoLinesStore batches inserts, avoids zombie writes on delete, and caps snapshots', async () => {
    const col = createMockCollection()
    const store = createMongoLinesStore({
        getCollection: () => col,
        flushIntervalMs: 50,
        maxBatchSize: 3,
        defaultReplayLimit: 2
    })

    store.enqueueInsert({ board: 'b1', id: 'g1', trazosId: 'u1', user: 'u1', layer: 0, data: { n: 1 }, timestamp: 1 })
    store.enqueueInsert({ board: 'b1', id: 'g2', trazosId: 'u1', user: 'u1', layer: 0, data: { n: 2 }, timestamp: 2 })
    assert.equal(col.ops.length, 0)
    assert.equal(store.pendingCount(), 2)

    // 3rd enqueue triggers maxBatchSize=3 flush
    store.enqueueInsert({ board: 'b1', id: 'g3', trazosId: 'u2', user: 'u2', layer: 0, data: { n: 3 }, timestamp: 3 })
    await store.flush()

    assert.equal(col.ops.filter((o) => o.type === 'insertMany').length, 1)
    assert.equal(col.docs.length, 3)

    // Queue pending doc for u1, then deleteUserLayer while another batch is in flight
    col.setInsertDelay(25)
    store.enqueueInsert({ board: 'b1', id: 'g4', trazosId: 'u2', user: 'u2', layer: 1, data: { n: 4 }, timestamp: 4 })
    store.enqueueInsert({ board: 'b1', id: 'g5', trazosId: 'u1', user: 'u1', layer: 0, data: { n: 5 }, timestamp: 5 })
    const deletePromise = store.deleteUserLayer('b1', 'u1', 0)
    await deletePromise

    // Ensure no unindexed data.id in delete filter
    const lastDelete = col.ops.findLast((o) => o.type === 'deleteMany')
    assert.equal(JSON.stringify(lastDelete.filter).includes('data.id'), false)

    // u1 layer 0 docs (g1, g2, and pending g5) are all gone; u2 g3 remains
    assert.equal(col.docs.some((d) => d.trazosId === 'u1' && d.layer === 0), false)
    assert.equal(col.docs.some((d) => d.id === 'g3'), true)

    // Snapshot with limit=2 flushes g4 and returns latest 2 in chronological order [g3, g4]
    col.setInsertDelay(0)
    const snap = await store.loadBoardSnapshot('b1', 2)
    assert.deepEqual(snap.map((s) => s.data.n), [3, 4])

    // deleteByGestureIds removes g3 without touching g4
    await store.deleteByGestureIds('b1', ['g3'])
    assert.deepEqual(col.docs.map((d) => d.id), ['g4'])

    await store.deleteBoard('b1')
    assert.equal(col.docs.length, 0)
})

test('board-stats maintains accurate in-memory counters and FIFO auto-erase queue', () => {
    const board = {}

    recordDrawStats(board, { event: 'PRESS', layer: 0, trazosId: 'u1', pointCount: 1, gestureId: 'g1', timestamp: 10 })
    recordDrawStats(board, { event: 'DRAGGED_BATCH', layer: 0, trazosId: 'u1', pointCount: 5, gestureId: 'g1', timestamp: 20 })
    recordDrawStats(board, { event: 'RELEASED', layer: 0, trazosId: 'u1', pointCount: 1, gestureId: 'g1', timestamp: 30 })

    recordDrawStats(board, { event: 'PRESS', layer: 1, trazosId: 'u2', pointCount: 1, gestureId: 'g2', timestamp: 40 })
    recordDrawStats(board, { event: 'RELEASED', layer: 1, trazosId: 'u2', pointCount: 1, gestureId: 'g2', timestamp: 50 })

    recordDrawStats(board, { event: 'RELEASED', layer: 0, trazosId: 'u1', pointCount: 1, gestureId: 'g3', timestamp: 60 })

    assert.equal(board.stats.raw, 10)
    assert.equal(board.stats.completed, 3)
    assert.deepEqual(board.stats.layers, [2, 1, 0, 0])

    // Auto-erase down to maxTrazos=2 pops oldest g1
    const stale = popStaleCompletedStrokes(board, 2)
    assert.deepEqual(stale.map((s) => s.gestureId), ['g1'])
    assert.equal(board.stats.completed, 2)
    assert.deepEqual(board.stats.layers, [1, 1, 0, 0])
    assert.equal(board.userStatsByTrazosId.get('u1').completed, 1)

    // Layer delete removes remaining layer 0 stroke g3 for u1
    recordLayerDeleteStats(board, 'u1', 0)
    assert.equal(board.stats.completed, 1)
    assert.deepEqual(board.stats.layers, [0, 1, 0, 0])

    // Merge pre-existing DB stats
    mergeSeededBoardStats(
        board,
        { raw: 5, completed: 2, layers: [1, 0, 1, 0], lastEventAt: 5 },
        [{ trazosId: 'u2', stats: { raw: 5, completed: 2, layers: [1, 0, 1, 0], lastEventAt: 5 } }]
    )
    assert.equal(board.stats.completed, 3)
    assert.deepEqual(board.stats.layers, [1, 1, 1, 0])

    recordUserDeleteStats(board, 'u2')
    assert.equal(board.userStatsByTrazosId.has('u2'), false)

    recordResetStats(board)
    assert.equal(board.stats.raw, 0)
    assert.equal(board.stats.completed, 0)
    assert.equal(board.completedStrokesFifo.length, 0)
})
