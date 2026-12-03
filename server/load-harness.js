import { fork } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { io } from 'socket.io-client'
import { createDragBatcher } from '../src/lib/utils/dragBatcher.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const serverEntryPath = path.join(__dirname, 'index.js')
const perfProbeUrl = pathToFileURL(path.join(__dirname, 'perf-probe.js')).href
const projectRoot = path.resolve(__dirname, '..')

export function getFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer()
        srv.unref()
        srv.on('error', reject)
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address()
            const port = typeof addr === 'object' && addr ? addr.port : null
            srv.close((err) => {
                if (err) reject(err)
                else resolve(port)
            })
        })
    })
}

export async function startTestServer({
    memoryEnabled = false,
    mongoUrl = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017',
    port = null,
    startupTimeoutMs = 10000,
    extraEnv = {}
} = {}) {
    const resolvedPort = port || await getFreePort()
    const child = fork(serverEntryPath, [], {
        cwd: projectRoot,
        execArgv: ['--import', perfProbeUrl],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        env: {
            ...process.env,
            PORT: String(resolvedPort),
            TRAZOS_MEMORY_ENABLED: memoryEnabled ? 'true' : 'false',
            MONGO_URL: mongoUrl,
            DEBUG_TRAZOS_SOCKET: 'false',
            ...extraEnv
        }
    })

    let stdoutBuffer = ''
    let stderrBuffer = ''
    let nextRequestId = 1
    const pendingIpc = new Map()

    child.on('message', (msg) => {
        if (!msg || typeof msg !== 'object' || !msg.requestId) return
        const resolver = pendingIpc.get(msg.requestId)
        if (!resolver) return
        pendingIpc.delete(msg.requestId)
        resolver.resolve(msg)
    })

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(
                `Server startup timed out after ${startupTimeoutMs}ms.\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`
            ))
        }, startupTimeoutMs)

        const onData = (chunk) => {
            stdoutBuffer += chunk.toString()
            if (stdoutBuffer.includes(`Running on *:${resolvedPort}`)) {
                clearTimeout(timer)
                child.stdout.off('data', onData)
                resolve()
            }
        }

        child.stdout.on('data', onData)
        child.stderr.on('data', (chunk) => {
            stderrBuffer += chunk.toString()
        })

        child.once('exit', (code, signal) => {
            clearTimeout(timer)
            for (const { reject: rej } of pendingIpc.values()) {
                rej(new Error(`Server exited early (code=${code}, signal=${signal})`))
            }
            pendingIpc.clear()
            reject(new Error(
                `Server exited before becoming ready (code=${code}, signal=${signal}).\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`
            ))
        })
    })

    function sendIpc(type, timeoutMs = 5000) {
        if (!child.connected) {
            return Promise.resolve(null)
        }
        const requestId = nextRequestId++
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pendingIpc.delete(requestId)
                reject(new Error(`IPC request ${type} timed out after ${timeoutMs}ms`))
            }, timeoutMs)

            pendingIpc.set(requestId, {
                resolve: (msg) => {
                    clearTimeout(timer)
                    resolve(msg)
                },
                reject: (err) => {
                    clearTimeout(timer)
                    reject(err)
                }
            })

            child.send({ type, requestId })
        })
    }

    return {
        port: resolvedPort,
        url: `http://127.0.0.1:${resolvedPort}`,
        pid: child.pid,
        getLogs() {
            return { stdout: stdoutBuffer, stderr: stderrBuffer }
        },
        async resetMetrics() {
            await sendIpc('perf:reset')
        },
        async getMetrics() {
            const response = await sendIpc('perf:snapshot')
            return response ? response.metrics : null
        },
        async stop() {
            if (child.exitCode !== null || child.signalCode !== null) return
            await new Promise((resolve) => {
                const killTimer = setTimeout(() => {
                    child.kill('SIGKILL')
                }, 3000)
                child.once('exit', () => {
                    clearTimeout(killTimer)
                    resolve()
                })
                child.kill('SIGTERM')
            })
        }
    }
}

export function computeStats(values) {
    if (!values.length) {
        return { count: 0, min: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 }
    }
    const sorted = [...values].sort((a, b) => a - b)
    const sum = sorted.reduce((acc, v) => acc + v, 0)
    const pct = (p) => {
        const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
        return Number(sorted[idx].toFixed(2))
    }
    return {
        count: sorted.length,
        min: Number(sorted[0].toFixed(2)),
        mean: Number((sum / sorted.length).toFixed(2)),
        p50: pct(50),
        p95: pct(95),
        p99: pct(99),
        max: Number(sorted[sorted.length - 1].toFixed(2))
    }
}

export async function runClientLoadScenario({
    url,
    clientCount = 10,
    roomCount = 1,
    roomPrefix = 'perf-room',
    drawerRatio = 0.3,
    eventsPerSecondPerDrawer = 30,
    strokePoints = 15,
    durationMs = 3000,
    connectTimeoutMs = 15000,
    settleMs = 600,
    httpPollIntervalMs = 0,
    clientBatch = true,
    dragBatchIntervalMs = 33,
    dragBatchMaxPoints = 16,
    server = null
} = {}) {
    const clients = []
    const connectLatenciesMs = []
    const joinLatenciesMs = []
    const broadcastLatenciesMs = []
    const httpLatenciesMs = []
    const sentTimestamps = new Map()
    const roomSizes = new Map()
    const errors = []

    let expectedBroadcasts = 0
    let receivedBroadcasts = 0
    let outboundPackets = 0
    let emittedEvents = 0
    let inboundPackets = 0
    let presenceEvents = 0
    let connectionsEvents = 0
    let httpErrors = 0
    let unexpectedDisconnects = 0
    let shuttingDown = false

    const drawerCount = Math.max(1, Math.min(clientCount, Math.round(clientCount * drawerRatio)))

    for (let i = 0; i < clientCount; i++) {
        const roomId = roomCount === 1
            ? `${roomPrefix}-0`
            : `${roomPrefix}-${i % roomCount}`
        roomSizes.set(roomId, (roomSizes.get(roomId) || 0) + 1)
    }

    async function connectClient(index) {
        const roomId = roomCount === 1
            ? `${roomPrefix}-0`
            : `${roomPrefix}-${index % roomCount}`
        const trazosId = 100000 + index
        const username = `sim_user_${index}`
        const startAt = performance.now()

        const socket = io(url, {
            query: { room_id: roomId },
            reconnection: false,
            timeout: connectTimeoutMs
        })

        let sessionReadyAt = null
        let latestPresenceCount = 0

        const readyPromise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error(`Client ${index} timed out waiting for connect/sessionInfo`))
            }, connectTimeoutMs)

            socket.once('connect', () => {
                connectLatenciesMs.push(performance.now() - startAt)
                socket.emit('clientConnectionEvent', {
                    id: trazosId,
                    username
                })
            })

            socket.once('boardSessionInfo', (info) => {
                sessionReadyAt = performance.now()
                joinLatenciesMs.push(sessionReadyAt - startAt)
                if (Number.isFinite(info?.onlineUsers)) {
                    latestPresenceCount = info.onlineUsers
                }
                clearTimeout(timer)
                resolve()
            })

            socket.once('connect_error', (err) => {
                clearTimeout(timer)
                reject(err)
            })
        })

        socket.on('boardPresence', (data) => {
            presenceEvents++
            if (Number.isFinite(data?.onlineUsers)) {
                latestPresenceCount = data.onlineUsers
            }
        })

        socket.on('connections', () => {
            connectionsEvents++
        })

        function recordIncomingDrawingEvent(data) {
            if (!data || data.id === trazosId) return
            if (data.e === 'DRAGGED_BATCH' && Array.isArray(data.points)) {
                for (let i = 0; i < data.points.length; i++) {
                    const pt = data.points[i]
                    receivedBroadcasts++
                    if (!Array.isArray(pt) || pt.length < 3 || !data.gesture_id) continue
                    const sentAt = sentTimestamps.get(`${data.gesture_id}:${pt[2]}`)
                    if (sentAt !== undefined) {
                        broadcastLatenciesMs.push(performance.now() - sentAt)
                    }
                }
                return
            }

            receivedBroadcasts++
            if (!data.gesture_id || data.t == null) return
            const sentAt = sentTimestamps.get(`${data.gesture_id}:${data.t}`)
            if (sentAt !== undefined) {
                broadcastLatenciesMs.push(performance.now() - sentAt)
            }
        }

        socket.on('externalMouseEvent', (data) => {
            outboundPackets++
            recordIncomingDrawingEvent(data)
        })

        socket.on('externalMouseBatch', (events) => {
            outboundPackets++
            if (!Array.isArray(events)) return
            for (let i = 0; i < events.length; i++) {
                recordIncomingDrawingEvent(events[i])
            }
        })

        socket.on('disconnect', (reason) => {
            if (!shuttingDown) {
                unexpectedDisconnects++
                errors.push(`Client ${index} disconnected unexpectedly: ${reason}`)
            }
        })

        socket.on('error', (err) => {
            errors.push(`Client ${index} socket error: ${err?.message || err}`)
        })

        const clientRecord = {
            index,
            roomId,
            trazosId,
            username,
            socket,
            getLatestPresenceCount: () => latestPresenceCount
        }
        clients.push(clientRecord)

        await readyPromise
        return clientRecord
    }

    let pollTimer = null

    try {
        await Promise.all(
            Array.from({ length: clientCount }, (_, idx) => connectClient(idx))
        )

        // Allow presence broadcasts from final joins to arrive before drawing phase
        await sleep(150)
        if (server) {
            await server.resetMetrics()
        }

        if (httpPollIntervalMs > 0) {
            pollTimer = setInterval(async () => {
                const start = performance.now()
                try {
                    const res = await fetch(`${url}/api/boards/active`)
                    if (!res.ok) httpErrors++
                    else await res.json()
                    httpLatenciesMs.push(performance.now() - start)
                } catch {
                    httpErrors++
                }
            }, httpPollIntervalMs)
        }

        const drawStart = performance.now()
        const intervalMs = Math.max(5, Math.round(1000 / eventsPerSecondPerDrawer))
        const drawerClients = clients.slice(0, drawerCount)

        await Promise.all(drawerClients.map(async (drawer, drawerIdx) => {
            const peersInRoom = (roomSizes.get(drawer.roomId) || 1) - 1
            const dragBatcher = clientBatch
                ? createDragBatcher({
                    intervalMs: dragBatchIntervalMs,
                    maxPoints: dragBatchMaxPoints,
                    emit: (payload) => {
                        inboundPackets++
                        drawer.socket.emit('externalMouseEvent', payload)
                    }
                })
                : null

            let strokeCounter = 0
            let pointIndex = 0
            let gestureId = `g_${drawerIdx}_${strokeCounter}`

            try {
                while (performance.now() - drawStart < durationMs) {
                    const isFirst = pointIndex === 0
                    const isLast = pointIndex === strokePoints - 1
                    const eventType = isFirst ? 'PRESS' : (isLast ? 'RELEASED' : 'DRAGGED')
                    const tVal = strokeCounter * 10000 + pointIndex
                    const x = Math.round((pointIndex * 17 + drawerIdx * 23) % 1200)
                    const y = Math.round((pointIndex * 13 + strokeCounter * 19) % 800)

                    sentTimestamps.set(`${gestureId}:${tVal}`, performance.now())
                    expectedBroadcasts += peersInRoom
                    emittedEvents++

                    if (eventType === 'DRAGGED' && dragBatcher) {
                        dragBatcher.push({
                            x,
                            y,
                            t: tVal,
                            layer: 0,
                            gestureId,
                            id: drawer.trazosId
                        })
                    } else {
                        if (dragBatcher) dragBatcher.flush()
                        const payload = eventType === 'DRAGGED'
                            ? {
                                e: 'DRAGGED',
                                x,
                                y,
                                t: tVal,
                                color: [175, 0, 255],
                                scale: 1,
                                brush_id: 'andiamo',
                                layer: 0,
                                gesture_id: gestureId,
                                id: drawer.trazosId
                            }
                            : {
                                e: eventType,
                                x,
                                y,
                                t: tVal,
                                color: [175, 0, 255],
                                alpha: 255,
                                stroke_weight: 1,
                                scale: 1,
                                brush_id: 'andiamo',
                                layer: 0,
                                fixed: false,
                                looping: true,
                                single_shot: false,
                                erase_duration: 2000,
                                joining: false,
                                gesture_id: gestureId,
                                id: drawer.trazosId
                            }

                        inboundPackets++
                        drawer.socket.emit('externalMouseEvent', payload)
                    }

                    if (isLast) {
                        strokeCounter++
                        pointIndex = 0
                        gestureId = `g_${drawerIdx}_${strokeCounter}`
                    } else {
                        pointIndex++
                    }

                    await sleep(intervalMs)
                }
            } finally {
                if (dragBatcher) dragBatcher.flush()
            }
        }))

        const drawElapsedMs = performance.now() - drawStart
        await sleep(settleMs)

        const serverMetrics = server ? await server.getMetrics() : null
        const deliveryRatio = expectedBroadcasts > 0
            ? Number(((receivedBroadcasts / expectedBroadcasts) * 100).toFixed(2))
            : 100

        return {
            config: {
                clientCount,
                roomCount,
                drawerCount,
                eventsPerSecondPerDrawer,
                durationMs,
                clientBatch
            },
            timing: {
                drawElapsedMs: Number(drawElapsedMs.toFixed(1)),
                connectMs: computeStats(connectLatenciesMs),
                joinMs: computeStats(joinLatenciesMs),
                broadcastLatencyMs: computeStats(broadcastLatenciesMs),
                httpActiveBoardsMs: computeStats(httpLatenciesMs)
            },
            throughput: {
                emittedEvents,
                inboundPackets,
                expectedBroadcasts,
                receivedBroadcasts,
                outboundPackets,
                deliveryPercent: deliveryRatio,
                inboundEventsPerSec: Number((emittedEvents / (drawElapsedMs / 1000)).toFixed(1)),
                inboundPacketsPerSec: Number((inboundPackets / (drawElapsedMs / 1000)).toFixed(1)),
                outboundBroadcastsPerSec: Number((receivedBroadcasts / (drawElapsedMs / 1000)).toFixed(1)),
                outboundPacketsPerSec: Number((outboundPackets / (drawElapsedMs / 1000)).toFixed(1)),
                presenceEvents,
                connectionsEvents
            },
            reliability: {
                unexpectedDisconnects,
                httpErrors,
                errorCount: errors.length,
                errors: errors.slice(0, 10),
                finalPresenceCounts: Array.from(
                    new Set(clients.map((c) => c.getLatestPresenceCount()))
                )
            },
            serverMetrics
        }
    } finally {
        if (pollTimer) clearInterval(pollTimer)
        shuttingDown = true
        await Promise.all(clients.map((client) => disconnectSocket(client.socket)))
    }
}

function disconnectSocket(socket) {
    if (!socket) return Promise.resolve()
    if (!socket.connected) {
        socket.close()
        return Promise.resolve()
    }
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            socket.close()
            resolve()
        }, 500)
        socket.once('disconnect', () => {
            clearTimeout(timer)
            resolve()
        })
        socket.disconnect()
    })
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}
