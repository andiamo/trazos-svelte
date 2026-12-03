import test from 'node:test'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { createBoardReplayManager } from './board-replay.js'
import { startTestServer } from './load-harness.js'

test('createBoardReplayManager serves delta within window and snapshot when stale or reset', () => {
    const manager = createBoardReplayManager({ maxEventsPerBoard: 4 })
    const board = {}

    const s1 = manager.recordDraw(board, { e: 'PRESS', gesture_id: 'g1', id: 1, layer: 0 })
    const s2 = manager.recordDraw(board, { e: 'RELEASED', gesture_id: 'g1', id: 1, layer: 0 })
    const s3 = manager.recordDraw(board, { e: 'PRESS', gesture_id: 'g2', id: 2, layer: 0 })

    assert.deepEqual([s1, s2, s3], [1, 2, 3])

    // Fresh client gets snapshot
    const fresh = manager.getReplayForClient(board, null)
    assert.equal(fresh.mode, 'snapshot')
    assert.equal(fresh.currentSeq, 3)
    assert.equal(fresh.lines.length, 3)

    // Reconnecting client at seq 1 gets delta with seq 2 and 3
    const delta = manager.getReplayForClient(board, 1)
    assert.equal(delta.mode, 'delta')
    assert.equal(delta.currentSeq, 3)
    assert.deepEqual(delta.lines.map((l) => l.seq), [2, 3])

    // Deleting g1 prunes g1 from snapshot, but delta from seq 1 still sees delete event
    const s4 = manager.recordDelete(board, { gesture_id: 'g1', id: 1, layer: 0 })
    assert.equal(s4, 4)

    const snapshotAfterDelete = manager.getReplayForClient(board, null)
    assert.equal(snapshotAfterDelete.mode, 'snapshot')
    assert.deepEqual(snapshotAfterDelete.lines.map((l) => l.data.gesture_id), ['g2'])

    const deltaAfterDelete = manager.getReplayForClient(board, 1)
    assert.equal(deltaAfterDelete.mode, 'delta')
    assert.equal(deltaAfterDelete.lines[deltaAfterDelete.lines.length - 1].kind, 'delete')

    // Overflowing maxEventsPerBoard=4 forces stale sinceSeq to snapshot
    manager.recordDraw(board, { e: 'PRESS', gesture_id: 'g3', id: 3, layer: 0 })
    manager.recordDraw(board, { e: 'PRESS', gesture_id: 'g4', id: 4, layer: 0 })
    manager.recordDraw(board, { e: 'PRESS', gesture_id: 'g5', id: 5, layer: 0 })

    const evictedFallback = manager.getReplayForClient(board, 1)
    assert.equal(evictedFallback.mode, 'snapshot')

    // Server reset clears buffer and forces older sinceSeq to snapshot
    const resetSeq = manager.recordBoardReset(board)
    const afterReset = manager.getReplayForClient(board, resetSeq - 1)
    assert.equal(afterReset.mode, 'snapshot')
    assert.equal(afterReset.lines.length, 0)
    assert.equal(afterReset.currentSeq, resetSeq)
})

test('explicit board replay delivers missed delta on reconnect without connectionStateRecovery', async () => {
    const server = await startTestServer({
        memoryEnabled: false,
        extraEnv: {
            TRAZOS_BROADCAST_BATCH_MS: '10',
            TRAZOS_DISCONNECT_ERASE_GRACE_MS: '5000'
        }
    })

    const sockets = []

    try {
        const connectClient = (roomId, id, sinceSeq = null) => new Promise((resolve, reject) => {
            const socket = io(server.url, {
                query: { room_id: roomId },
                reconnection: false
            })
            sockets.push(socket)
            let sessionInfo = null
            let previousLines = null

            socket.on('boardSessionInfo', (info) => {
                sessionInfo = info
            })
            socket.on('previousLines', (payload) => {
                previousLines = payload
            })
            socket.once('connect', () => {
                const con = { id, username: `user_${id}` }
                if (sinceSeq !== null) con.sinceSeq = sinceSeq
                socket.emit('clientConnectionEvent', con)
                setTimeout(() => resolve({ socket, getSessionInfo: () => sessionInfo, getPreviousLines: () => previousLines }), 120)
            })
            socket.once('connect_error', reject)
        })

        const clientA = await connectClient('replay-room', 101)
        const clientB = await connectClient('replay-room', 202)
        assert.equal(clientA.getSessionInfo().currentSeq, 0)

        let lastSeqSeenByB = 0
        clientB.socket.on('externalMouseBatch', (events) => {
            for (const ev of events) {
                if (Number.isInteger(ev?.seq)) {
                    lastSeqSeenByB = Math.max(lastSeqSeenByB, ev.seq)
                }
            }
        })

        // Client A draws g1 while B is online
        clientA.socket.emit('externalMouseEvent', {
            e: 'PRESS',
            x: 10,
            y: 20,
            t: 0,
            layer: 0,
            gesture_id: 'g1',
            id: 101
        })
        await new Promise((resolve) => setTimeout(resolve, 60))
        assert.equal(lastSeqSeenByB, 1)

        // Client B drops transport (simulates brief network drop, not clean namespace disconnect)
        let deleteReceivedByA = 0
        clientA.socket.on('deleteEvent', () => {
            deleteReceivedByA++
        })
        clientB.socket.io.engine.close()
        await new Promise((resolve) => setTimeout(resolve, 100))

        // Grace period should prevent immediate erasure of B on brief drop
        assert.equal(deleteReceivedByA, 0)

        // While B is offline, A draws g2 and deletes layer 1
        clientA.socket.emit('externalMouseEvent', {
            e: 'PRESS',
            x: 50,
            y: 60,
            t: 0,
            layer: 0,
            gesture_id: 'g2',
            id: 101
        })
        clientA.socket.emit('deleteEvent', { layer: 1, id: 101 })
        await new Promise((resolve) => setTimeout(resolve, 60))

        // Client B reconnects with sinceSeq=1
        const clientBReconnected = await connectClient('replay-room', 202, lastSeqSeenByB)
        const replay = clientBReconnected.getPreviousLines()
        assert.ok(replay)
        assert.equal(replay.mode, 'delta')
        assert.equal(replay.currentSeq, 3)
        assert.equal(replay.lines.length, 2)
        assert.equal(replay.lines[0].kind, 'draw')
        assert.equal(replay.lines[0].data.gesture_id, 'g2')
        assert.equal(replay.lines[1].kind, 'delete')
        assert.equal(replay.lines[1].data.layer, 1)

        // Fresh Client C gets snapshot with both g1 and g2
        const clientC = await connectClient('replay-room', 303, null)
        const snapshot = clientC.getPreviousLines()
        assert.ok(snapshot)
        assert.equal(snapshot.mode, 'snapshot')
        assert.deepEqual(
            snapshot.lines.map((l) => l.data.gesture_id),
            ['g1', 'g2']
        )
    } finally {
        for (const s of sockets) {
            if (s.connected) s.disconnect()
            s.close()
        }
        await server.stop()
    }
})
