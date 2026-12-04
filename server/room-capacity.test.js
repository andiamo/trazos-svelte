import test from 'node:test'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'
import { startTestServer } from './load-harness.js'

test('TRAZOS_ROOM_MAX_CLIENTS rejects excess clients with boardFull and allows new joins once space opens', async () => {
    const server = await startTestServer({
        memoryEnabled: false,
        extraEnv: {
            TRAZOS_ROOM_MAX_CLIENTS: '2',
            TRAZOS_PRESENCE_DEBOUNCE_MS: '0'
        }
    })

    const sockets = []

    function connectAttempt(roomId, id) {
        return new Promise((resolve, reject) => {
            const socket = io(server.url, {
                query: { room_id: roomId },
                reconnection: false
            })
            sockets.push(socket)

            socket.once('boardSessionInfo', (info) => {
                socket.emit('clientConnectionEvent', { id, username: `user_${id}` })
                resolve({ status: 'joined', socket, info })
            })

            socket.once('boardFull', (payload) => {
                resolve({ status: 'full', socket, payload })
            })

            socket.once('connect_error', reject)
        })
    }

    try {
        const first = await connectAttempt('cap-room', 1)
        const second = await connectAttempt('cap-room', 2)
        assert.equal(first.status, 'joined')
        assert.equal(second.status, 'joined')
        assert.equal(second.info.onlineUsers, 2)

        // Third client in the same room is rejected with boardFull and disconnected
        const third = await connectAttempt('cap-room', 3)
        assert.equal(third.status, 'full')
        assert.deepEqual(third.payload, {
            roomId: 'cap-room',
            maxClients: 2,
            onlineUsers: 2
        })

        await new Promise((resolve) => {
            if (!third.socket.connected) {
                resolve()
                return
            }
            third.socket.once('disconnect', resolve)
        })

        // Another room remains completely unaffected
        const otherRoomClient = await connectAttempt('other-room', 4)
        assert.equal(otherRoomClient.status, 'joined')

        // Active boards still shows cap-room with 2 connections (not 3)
        const activeRes = await fetch(`${server.url}/api/boards/active`)
        const activePayload = await activeRes.json()
        const capBoard = activePayload.boards.find((b) => b.id === 'cap-room')
        assert.equal(capBoard?.connections, 2)

        // Once first client disconnects, a new client can join cap-room again
        await new Promise((resolve) => {
            first.socket.once('disconnect', resolve)
            first.socket.disconnect()
        })
        await new Promise((resolve) => setTimeout(resolve, 40))

        const replacement = await connectAttempt('cap-room', 5)
        assert.equal(replacement.status, 'joined')
        assert.equal(replacement.info.onlineUsers, 2)
    } finally {
        for (const s of sockets) {
            if (s.connected) s.disconnect()
            s.close()
        }
        await server.stop()
    }
})

test('TRAZOS_ROOM_MAX_CLIENTS=0 disables the per-room capacity cap', async () => {
    const server = await startTestServer({
        memoryEnabled: false,
        extraEnv: {
            TRAZOS_ROOM_MAX_CLIENTS: '0'
        }
    })

    const sockets = []

    try {
        const joined = await Promise.all([1, 2, 3].map(() => new Promise((resolve, reject) => {
            const socket = io(server.url, {
                query: { room_id: 'unlimited-room' },
                reconnection: false
            })
            sockets.push(socket)
            socket.once('boardSessionInfo', (info) => resolve(info))
            socket.once('boardFull', () => reject(new Error('unexpected boardFull when limit is 0')))
            socket.once('connect_error', reject)
        })))

        assert.equal(joined.length, 3)
    } finally {
        for (const s of sockets) {
            if (s.connected) s.disconnect()
            s.close()
        }
        await server.stop()
    }
})
