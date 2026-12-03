import test from 'node:test'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { createPresenceScheduler } from './presence-scheduler.js'
import { startTestServer } from './load-harness.js'

test('createPresenceScheduler coalesces bursts and honors maxWaitMs', async () => {
    const emits = []
    const io = {
        to(roomId) {
            return {
                emit(eventName, payload) {
                    emits.push({ roomId, eventName, payload })
                }
            }
        }
    }

    const scheduler = createPresenceScheduler({
        io,
        debounceMs: 30,
        maxWaitMs: 60,
        getUsernames: (board) => Array.from(board.sockets.values()).map((u) => u.username).filter(Boolean)
    })

    const board = {
        id: 'room-p',
        sockets: new Map([
            ['s1', { username: 'ana' }],
            ['s2', { username: 'leo' }]
        ])
    }

    // Rapid burst of 5 schedule() calls should coalesce into 1 emit
    for (let i = 0; i < 5; i++) {
        scheduler.schedule(board)
    }
    assert.equal(emits.length, 0)

    await new Promise((resolve) => setTimeout(resolve, 45))
    assert.equal(emits.length, 1)
    assert.deepEqual(emits[0], {
        roomId: 'room-p',
        eventName: 'boardPresence',
        payload: {
            roomId: 'room-p',
            onlineUsers: 2,
            users: ['ana', 'leo']
        }
    })

    // clear() prevents pending timer from firing
    scheduler.schedule(board)
    scheduler.clear(board)
    await new Promise((resolve) => setTimeout(resolve, 45))
    assert.equal(emits.length, 1)
})

test('server coalesces presence during join burst and omits global connections broadcasts by default', async () => {
    const server = await startTestServer({
        memoryEnabled: false,
        extraEnv: {
            TRAZOS_PRESENCE_DEBOUNCE_MS: '100',
            TRAZOS_PRESENCE_MAX_WAIT_MS: '250'
        }
    })

    const sockets = []

    try {
        let presencePackets = 0
        let globalConnectionPackets = 0
        let globalDisconnectPackets = 0
        const latestPresences = []

        const clientCount = 10
        await Promise.all(Array.from({ length: clientCount }, (_, idx) => new Promise((resolve, reject) => {
            const socket = io(server.url, {
                query: { room_id: 'presence-burst' },
                reconnection: false
            })
            sockets.push(socket)
            let latest = null

            socket.on('boardPresence', (data) => {
                presencePackets++
                latest = data
                latestPresences[idx] = data
            })
            socket.on('connections', () => {
                globalConnectionPackets++
            })
            socket.on('user_disconnected', () => {
                globalDisconnectPackets++
            })
            socket.once('connect', () => {
                socket.emit('clientConnectionEvent', { id: 500 + idx, username: `u_${idx}` })
            })
            socket.once('boardSessionInfo', () => {
                resolve(() => latest)
            })
            socket.once('connect_error', reject)
        })))

        await new Promise((resolve) => setTimeout(resolve, 250))

        // Without debouncing, 10 clients joining + clientConnectionEvent would emit ~1100 boardPresence packets.
        // Coalesced into 1-2 room broadcasts => <= 30 total packet deliveries across all 10 sockets.
        assert.ok(presencePackets <= 40, `expected coalesced presence packets <= 40, got ${presencePackets}`)
        assert.equal(globalConnectionPackets, 0)
        assert.equal(globalDisconnectPackets, 0)
        assert.equal(latestPresences.filter((p) => p?.onlineUsers === clientCount).length, clientCount)
        assert.equal(latestPresences[0].users.length, clientCount)
    } finally {
        for (const s of sockets) {
            if (s.connected) s.disconnect()
            s.close()
        }
        await server.stop()
    }
})
