export function createEmptyStats() {
    return {
        raw: 0,
        completed: 0,
        lastEventAt: null,
        layers: [0, 0, 0, 0]
    }
}

export function ensureBoardStatsState(board) {
    if (!board.stats) {
        board.stats = createEmptyStats()
    }
    if (!board.userStatsByTrazosId) {
        board.userStatsByTrazosId = new Map()
    }
    if (!board.activeStrokesBySocket) {
        board.activeStrokesBySocket = new Map()
    }
    if (!Array.isArray(board.completedStrokesFifo)) {
        board.completedStrokesFifo = []
    }
}

function ensureUserStats(board, trazosId) {
    ensureBoardStatsState(board)
    const key = String(trazosId || '')
    if (!key) return null
    if (!board.userStatsByTrazosId.has(key)) {
        board.userStatsByTrazosId.set(key, createEmptyStats())
    }
    return board.userStatsByTrazosId.get(key)
}

function addStats(target, { rawDelta = 0, completedDelta = 0, layer = 0, timestamp = null }) {
    if (!target) return
    target.raw = Math.max(0, target.raw + rawDelta)
    target.completed = Math.max(0, target.completed + completedDelta)
    const layerIndex = Number(layer || 0)
    if (layerIndex >= 0 && layerIndex < target.layers.length) {
        target.layers[layerIndex] = Math.max(0, target.layers[layerIndex] + completedDelta)
    }
    if (timestamp && (!target.lastEventAt || timestamp > target.lastEventAt)) {
        target.lastEventAt = timestamp
    }
}

export function recordDrawStats(board, {
    event,
    layer = 0,
    trazosId = null,
    pointCount = 1,
    gestureId = null,
    timestamp = new Date()
}) {
    ensureBoardStatsState(board)
    const completedDelta = event === 'RELEASED' ? 1 : 0
    const delta = { rawDelta: pointCount, completedDelta, layer, timestamp }
    addStats(board.stats, delta)

    if (trazosId) {
        const userStats = ensureUserStats(board, trazosId)
        addStats(userStats, delta)
    }

    if (event === 'RELEASED' && gestureId) {
        board.completedStrokesFifo.push({
            gestureId: String(gestureId),
            layer: Number(layer || 0),
            ownerId: trazosId ? String(trazosId) : ''
        })
    }
}

export function recordLayerDeleteStats(board, trazosId, layer) {
    ensureBoardStatsState(board)
    const normalizedLayer = Number(layer || 0)
    const key = String(trazosId || '')

    if (key && board.userStatsByTrazosId.has(key)) {
        const userStats = board.userStatsByTrazosId.get(key)
        if (normalizedLayer >= 0 && normalizedLayer < userStats.layers.length) {
            const removed = userStats.layers[normalizedLayer]
            userStats.layers[normalizedLayer] = 0
            userStats.completed = Math.max(0, userStats.completed - removed)
            board.stats.layers[normalizedLayer] = Math.max(0, board.stats.layers[normalizedLayer] - removed)
            board.stats.completed = Math.max(0, board.stats.completed - removed)
        }
    }

    if (board.completedStrokesFifo.length > 0 && key) {
        board.completedStrokesFifo = board.completedStrokesFifo.filter(
            (item) => !(item.ownerId === key && item.layer === normalizedLayer)
        )
    }
}

export function recordUserDeleteStats(board, trazosId) {
    ensureBoardStatsState(board)
    const key = String(trazosId || '')
    if (!key) return

    const userStats = board.userStatsByTrazosId.get(key)
    if (userStats) {
        board.stats.raw = Math.max(0, board.stats.raw - userStats.raw)
        board.stats.completed = Math.max(0, board.stats.completed - userStats.completed)
        for (let i = 0; i < board.stats.layers.length; i++) {
            board.stats.layers[i] = Math.max(0, board.stats.layers[i] - userStats.layers[i])
        }
        board.userStatsByTrazosId.delete(key)
    }

    if (board.completedStrokesFifo.length > 0) {
        board.completedStrokesFifo = board.completedStrokesFifo.filter((item) => item.ownerId !== key)
    }
}

export function recordResetStats(board) {
    ensureBoardStatsState(board)
    board.stats = createEmptyStats()
    board.userStatsByTrazosId.clear()
    board.completedStrokesFifo.length = 0
}

export function popStaleCompletedStrokes(board, maxTrazos) {
    ensureBoardStatsState(board)
    const safeMax = Number(maxTrazos)
    if (!Number.isInteger(safeMax) || safeMax < 1) return []
    const excess = board.completedStrokesFifo.length - safeMax
    if (excess <= 0) return []

    const stale = board.completedStrokesFifo.splice(0, excess)
    for (const stroke of stale) {
        addStats(board.stats, { completedDelta: -1, layer: stroke.layer })
        if (stroke.ownerId && board.userStatsByTrazosId.has(stroke.ownerId)) {
            addStats(board.userStatsByTrazosId.get(stroke.ownerId), {
                completedDelta: -1,
                layer: stroke.layer
            })
        }
    }
    return stale
}

export function mergeSeededBoardStats(board, boardSeed, userSeeds = []) {
    ensureBoardStatsState(board)
    if (boardSeed) {
        board.stats.raw += boardSeed.raw
        board.stats.completed += boardSeed.completed
        for (let i = 0; i < board.stats.layers.length; i++) {
            board.stats.layers[i] += boardSeed.layers[i]
        }
        if (boardSeed.lastEventAt && (!board.stats.lastEventAt || boardSeed.lastEventAt > board.stats.lastEventAt)) {
            board.stats.lastEventAt = boardSeed.lastEventAt
        }
    }

    for (const { trazosId, stats } of userSeeds) {
        if (!trazosId || !stats) continue
        const target = ensureUserStats(board, trazosId)
        target.raw += stats.raw
        target.completed += stats.completed
        for (let i = 0; i < target.layers.length; i++) {
            target.layers[i] += stats.layers[i]
        }
        if (stats.lastEventAt && (!target.lastEventAt || stats.lastEventAt > target.lastEventAt)) {
            target.lastEventAt = stats.lastEventAt
        }
    }
}
