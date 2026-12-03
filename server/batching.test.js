import test from 'node:test'
import assert from 'node:assert/strict'
import { createRoomBroadcastBatcher } from './broadcast-batcher.js'
import { createDragBatcher } from '../src/lib/utils/dragBatcher.js'

test('createRoomBroadcastBatcher coalesces multiple events into one room emit', async () => {
    const emitted = []
    const io = {
        to(roomId) {
            return {
                emit(eventName, payload) {
                    emitted.push({ roomId, eventName, payload })
                }
            }
        }
    }

    const batcher = createRoomBroadcastBatcher({ io, intervalMs: 15, maxBatchSize: 10 })
    const board = {
        id: 'room-1',
        sockets: new Map([['s1', {}], ['s2', {}]]),
        pendingBroadcasts: [],
        broadcastTimer: null
    }
    const fakeSocket = {
        broadcast: {
            to() {
                throw new Error('should batch instead of calling unbatched broadcast')
            }
        }
    }

    assert.equal(batcher.enqueue(fakeSocket, board, { e: 'PRESS', id: 1 }), true)
    assert.equal(batcher.enqueue(fakeSocket, board, { e: 'DRAGGED', id: 2 }), true)
    assert.equal(emitted.length, 0)

    await new Promise((resolve) => setTimeout(resolve, 40))

    assert.equal(emitted.length, 1)
    assert.equal(emitted[0].roomId, 'room-1')
    assert.equal(emitted[0].eventName, 'externalMouseBatch')
    assert.deepEqual(emitted[0].payload, [
        { e: 'PRESS', id: 1 },
        { e: 'DRAGGED', id: 2 }
    ])
})

test('createRoomBroadcastBatcher skips broadcasts when room has only one client', () => {
    let emitCount = 0
    const io = {
        to() {
            return {
                emit() {
                    emitCount++
                }
            }
        }
    }

    const batcher = createRoomBroadcastBatcher({ io, intervalMs: 15 })
    const soloBoard = {
        id: 'solo',
        sockets: new Map([['s1', {}]]),
        pendingBroadcasts: [],
        broadcastTimer: null
    }

    assert.equal(batcher.enqueue({}, soloBoard, { e: 'PRESS', id: 1 }), false)
    assert.equal(batcher.flush(soloBoard), 0)
    assert.equal(emitCount, 0)
})

test('createDragBatcher batches drag points and flushes on gesture change', () => {
    const sent = []
    const batcher = createDragBatcher({
        intervalMs: 100,
        maxPoints: 3,
        emit: (payload) => sent.push(payload)
    })

    batcher.push({ x: 10, y: 20, t: 5, layer: 0, gestureId: 'g1', id: 7 })
    batcher.push({ x: 15, y: 25, t: 15, layer: 0, gestureId: 'g1', id: 7 })
    assert.equal(sent.length, 0)

    // Pushing a third point hits maxPoints=3 and flushes a compact DRAGGED_BATCH
    batcher.push({ x: 20, y: 30, t: 25, layer: 0, gestureId: 'g1', id: 7 })
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0], {
        e: 'DRAGGED_BATCH',
        layer: 0,
        gesture_id: 'g1',
        id: 7,
        points: [[10, 20, 5], [15, 25, 15], [20, 30, 25]]
    })

    // Single point flushed emits compact DRAGGED without redundant styling fields
    batcher.push({ x: 40, y: 50, t: 35, layer: 1, gestureId: 'g2', id: 7 })
    batcher.flush()
    assert.equal(sent.length, 2)
    assert.deepEqual(sent[1], {
        e: 'DRAGGED',
        x: 40,
        y: 50,
        t: 35,
        layer: 1,
        gesture_id: 'g2',
        id: 7
    })
})
