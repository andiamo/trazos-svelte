import test from 'node:test'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { runClientLoadScenario, startTestServer } from './load-harness.js'

const configuredLevels = (process.env.TRAZOS_PERF_CLIENTS || '5,15,30')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 1)

test('server scales across simulated client counts with full delivery and bounded latency', async (t) => {
    const server = await startTestServer({ memoryEnabled: false })

    try {
        for (const clientCount of configuredLevels) {
            await t.test(`simulating ${clientCount} clients in a single room`, async (st) => {
                const result = await runClientLoadScenario({
                    url: server.url,
                    clientCount,
                    roomCount: 1,
                    roomPrefix: `perf-${clientCount}`,
                    drawerRatio: 0.3,
                    eventsPerSecondPerDrawer: 25,
                    durationMs: 900,
                    settleMs: 500,
                    httpPollIntervalMs: 300,
                    server
                })

                st.diagnostic(
                    `clients=${clientCount} ` +
                    `out/s=${result.throughput.outboundBroadcastsPerSec} ` +
                    `delivery=${result.throughput.deliveryPercent}% ` +
                    `lat_p50=${result.timing.broadcastLatencyMs.p50}ms ` +
                    `lat_p95=${result.timing.broadcastLatencyMs.p95}ms ` +
                    `cpu=${result.serverMetrics.cpuPercent}% ` +
                    `rss=${result.serverMetrics.rssMb}MB ` +
                    `el_p95=${result.serverMetrics.eventLoopLagMs.p95}ms`
                )

                assert.equal(result.reliability.unexpectedDisconnects, 0)
                assert.equal(result.reliability.httpErrors, 0)
                assert.equal(result.reliability.errorCount, 0)
                assert.equal(result.throughput.deliveryPercent, 100)
                assert.ok(result.throughput.receivedBroadcasts > 0)
                assert.ok(
                    result.reliability.finalPresenceCounts.includes(clientCount),
                    `expected presence to reach ${clientCount}, got ${JSON.stringify(result.reliability.finalPresenceCounts)}`
                )
                assert.ok(
                    result.timing.broadcastLatencyMs.p95 < 1000,
                    `p95 broadcast latency too high: ${result.timing.broadcastLatencyMs.p95}ms`
                )
                assert.ok(
                    result.serverMetrics.eventLoopLagMs.p95 < 500,
                    `p95 event loop lag too high: ${result.serverMetrics.eventLoopLagMs.p95}ms`
                )
            })
        }
    } finally {
        await server.stop()
    }
})

test('server isolates rooms, updates /api/boards/active, and cleans up on disconnect', async () => {
    const server = await startTestServer({ memoryEnabled: false })
    const sockets = []

    try {
        const connectToRoom = (roomId, id, isPrivate = false) => new Promise((resolve, reject) => {
            const socket = io(server.url, {
                query: {
                    room_id: roomId,
                    ...(isPrivate ? { private: '1' } : {})
                },
                reconnection: false
            })
            sockets.push(socket)
            socket.once('connect', () => {
                socket.emit('clientConnectionEvent', { id, username: `user_${id}` })
            })
            socket.once('boardSessionInfo', () => resolve(socket))
            socket.once('connect_error', reject)
        })

        const [roomASender, roomAReceiver, roomBReceiver, privateClient] = await Promise.all([
            connectToRoom('room-alpha', 1),
            connectToRoom('room-alpha', 2),
            connectToRoom('room-beta', 3),
            connectToRoom('room-secret', 4, true)
        ])

        const activeRes = await fetch(`${server.url}/api/boards/active`)
        assert.equal(activeRes.status, 200)
        const activePayload = await activeRes.json()
        const publicIds = activePayload.boards.map((board) => board.id)
        assert.ok(publicIds.includes('room-alpha'))
        assert.ok(publicIds.includes('room-beta'))
        assert.ok(!publicIds.includes('room-secret'))

        let roomAReceived = 0
        let roomBReceived = 0
        roomAReceiver.on('externalMouseEvent', () => {
            roomAReceived++
        })
        roomAReceiver.on('externalMouseBatch', (events) => {
            if (Array.isArray(events)) {
                roomAReceived += events.filter((ev) => ev?.id !== 2).length
            }
        })
        roomBReceiver.on('externalMouseEvent', () => {
            roomBReceived++
        })
        roomBReceiver.on('externalMouseBatch', (events) => {
            if (Array.isArray(events)) {
                roomBReceived += events.filter((ev) => ev?.id !== 3).length
            }
        })

        roomASender.emit('externalMouseEvent', {
            e: 'PRESS',
            x: 100,
            y: 120,
            t: 0,
            layer: 0,
            gesture_id: 'iso_1',
            id: 1
        })

        await new Promise((resolve) => setTimeout(resolve, 150))

        assert.equal(roomAReceived, 1)
        assert.equal(roomBReceived, 0)

        await Promise.all([roomASender, roomAReceiver, roomBReceiver, privateClient].map((socket) => (
            new Promise((resolve) => {
                if (!socket.connected) {
                    resolve()
                    return
                }
                socket.once('disconnect', resolve)
                socket.disconnect()
            })
        )))

        await new Promise((resolve) => setTimeout(resolve, 100))
        const afterRes = await fetch(`${server.url}/api/boards/active`)
        const afterPayload = await afterRes.json()
        assert.deepEqual(afterPayload.boards, [])
    } finally {
        for (const socket of sockets) {
            if (socket.connected) socket.disconnect()
            socket.close()
        }
        await server.stop()
    }
})
